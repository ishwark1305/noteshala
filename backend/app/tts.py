import base64
import binascii
from io import BytesIO
import re
import time
import wave

import httpx

from app.config import settings
from app.security import scrub_api_secrets

_TTS_URL = "https://api.sarvam.ai/text-to-speech"
_MAX_ATTEMPTS = 3
_RETRY_BASE_SECONDS = 1
_SENTENCE_BOUNDARY = re.compile(r"(?<=[.!?।。！？])\s+")


def synthesize(
    text: str,
    language_code: str,
    speaker: str,
    pace: float = 1.0,
) -> bytes:
    if not settings.sarvam_api_key:
        raise RuntimeError("SARVAM_API_KEY must be configured")
    if not text.strip():
        raise ValueError("Text to synthesize must not be empty")
    if len(text) > 2500:
        raise ValueError("Sarvam TTS accepts at most 2,500 characters per request")
    if not 0.5 <= pace <= 2.0:
        raise ValueError("Sarvam TTS pace must be between 0.5 and 2.0")
    if not speaker:
        raise ValueError("A Sarvam speaker must be provided")

    payload = {
        "text": text,
        "language_code": language_code,
        "speaker": speaker,
        "model": settings.sarvam_tts_model,
        "pace": pace,
        "output_audio_codec": "wav",
    }
    headers = {"api-subscription-key": settings.sarvam_api_key}

    for attempt in range(_MAX_ATTEMPTS):
        try:
            response = httpx.post(
                _TTS_URL,
                json=payload,
                headers=headers,
                timeout=settings.sarvam_timeout_seconds,
            )
        except httpx.TimeoutException as error:
            if attempt == _MAX_ATTEMPTS - 1:
                raise RuntimeError("Sarvam TTS request timed out after retries") from error
            time.sleep(_RETRY_BASE_SECONDS * (2**attempt))
            continue
        except httpx.RequestError as error:
            if attempt == _MAX_ATTEMPTS - 1:
                raise RuntimeError("Sarvam TTS request failed after retries") from error
            time.sleep(_RETRY_BASE_SECONDS * (2**attempt))
            continue

        if response.status_code == 400:
            raise RuntimeError(f"Sarvam TTS rejected the request: {_error_detail(response)}")
        if response.status_code == 429 or response.status_code >= 500:
            if attempt == _MAX_ATTEMPTS - 1:
                raise RuntimeError(
                    f"Sarvam TTS failed with HTTP {response.status_code} after retries"
                )
            time.sleep(_RETRY_BASE_SECONDS * (2**attempt))
            continue
        if not response.is_success:
            raise RuntimeError(
                f"Sarvam TTS request failed with HTTP {response.status_code}: "
                f"{_error_detail(response)}"
            )

        try:
            audios = response.json()["audios"]
            encoded_audio = audios[0]
            audio_bytes = base64.b64decode(encoded_audio, validate=True)
        except (KeyError, IndexError, TypeError, ValueError, binascii.Error) as error:
            raise RuntimeError("Sarvam TTS returned an invalid audio response") from error
        if not audio_bytes:
            raise RuntimeError("Sarvam TTS returned empty audio")
        return audio_bytes

    raise RuntimeError("Sarvam TTS request failed without a response")


def split_text(text: str, limit: int = 2400) -> list[str]:
    if limit < 1:
        raise ValueError("limit must be greater than zero")
    text = text.strip()
    if not text:
        return []

    pieces: list[str] = []
    current = ""
    for sentence in _SENTENCE_BOUNDARY.split(text):
        sentence = sentence.strip()
        if not sentence:
            continue
        sentence_parts = _split_long_sentence(sentence, limit)
        for part in sentence_parts:
            candidate = f"{current} {part}".strip() if current else part
            if len(candidate) <= limit:
                current = candidate
            else:
                if current:
                    pieces.append(current)
                current = part
    if current:
        pieces.append(current)
    return pieces


def concat_wav(list_of_wav_bytes: list[bytes]) -> bytes:
    if not list_of_wav_bytes:
        raise ValueError("At least one WAV file is required")

    frames: list[bytes] = []
    reference_params = None
    for wav_bytes in list_of_wav_bytes:
        try:
            with wave.open(BytesIO(wav_bytes), "rb") as source:
                params = source.getparams()
                if params.comptype != "NONE":
                    raise ValueError("Only uncompressed PCM WAV audio is supported")
                if reference_params is None:
                    reference_params = params
                elif (
                    params.nchannels != reference_params.nchannels
                    or params.sampwidth != reference_params.sampwidth
                    or params.framerate != reference_params.framerate
                    or params.comptype != reference_params.comptype
                ):
                    raise ValueError("WAV inputs must use matching audio parameters")
                frames.append(source.readframes(params.nframes))
        except (wave.Error, EOFError) as error:
            raise ValueError("Invalid WAV audio") from error

    if reference_params is None:
        raise ValueError("At least one WAV file is required")
    silence_sample = (
        b"\x80" if reference_params.sampwidth == 1 else bytes(reference_params.sampwidth)
    )
    silence_frame = silence_sample * reference_params.nchannels
    silence = silence_frame * round(reference_params.framerate * 0.3)
    output = BytesIO()
    with wave.open(output, "wb") as target:
        target.setnchannels(reference_params.nchannels)
        target.setsampwidth(reference_params.sampwidth)
        target.setframerate(reference_params.framerate)
        target.setcomptype("NONE", "not compressed")
        for index, audio_frames in enumerate(frames):
            if index:
                target.writeframes(silence)
            target.writeframes(audio_frames)
    return output.getvalue()


def synthesize_script(turns: list[dict[str, str]], language_code: str) -> bytes:
    audio_pieces = []
    for turn in turns:
        speaker_code = turn.get("speaker")
        if speaker_code not in {"A", "B"}:
            raise ValueError("Audio turn speaker must be A or B")
        voice = settings.sarvam_voice_a if speaker_code == "A" else settings.sarvam_voice_b
        if not voice:
            raise RuntimeError(f"SARVAM_VOICE_{speaker_code} must be configured")
        for piece in split_text(turn.get("text", ""), settings.sarvam_text_limit):
            audio_pieces.append(synthesize(piece, language_code, voice))
    return concat_wav(audio_pieces)


def _split_long_sentence(sentence: str, limit: int) -> list[str]:
    if len(sentence) <= limit:
        return [sentence]
    words = sentence.split()
    parts: list[str] = []
    current = ""
    for word in words:
        if len(word) > limit:
            raise ValueError("A single word exceeds the TTS character limit")
        candidate = f"{current} {word}".strip() if current else word
        if len(candidate) <= limit:
            current = candidate
        else:
            parts.append(current)
            current = word
    if current:
        parts.append(current)
    return parts


def _error_detail(response: httpx.Response) -> str:
    try:
        body = response.json()
    except ValueError:
        return "request was rejected"
    if not isinstance(body, dict):
        return "request was rejected"
    error = body.get("error", {})
    if isinstance(error, dict) and isinstance(error.get("message"), str):
        return scrub_api_secrets(error["message"])[:300]
    return "request was rejected"
