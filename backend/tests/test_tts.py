from io import BytesIO
import base64
import wave

import pytest

from app import tts
from app.config import settings


def _wav_bytes(frames: int = 100) -> bytes:
    output = BytesIO()
    with wave.open(output, "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(1000)
        wav_file.writeframes(b"\x00\x00" * frames)
    return output.getvalue()


def test_split_text_respects_limit_and_preserves_words() -> None:
    text = "A short sentence. This sentence has several words to split safely."

    pieces = tts.split_text(text, limit=15)

    assert pieces
    assert all(len(piece) <= 15 for piece in pieces)
    assert " ".join(pieces).split() == text.split()


def test_split_text_rejects_an_unbreakable_word() -> None:
    with pytest.raises(ValueError, match="single word exceeds"):
        tts.split_text("supercalifragilistic", limit=8)


def test_concat_wav_writes_valid_audio_with_silence_between_turns() -> None:
    combined = tts.concat_wav([_wav_bytes(), _wav_bytes()])

    with wave.open(BytesIO(combined), "rb") as wav_file:
        assert wav_file.getframerate() == 1000
        assert wav_file.getnchannels() == 1
        assert wav_file.getnframes() == 500
        assert wav_file.getcomptype() == "NONE"


def test_synthesize_sends_configured_model_speaker_and_auth_header(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    request: dict = {}

    class FakeResponse:
        status_code = 200
        is_success = True

        def json(self) -> dict:
            return {"audios": [base64.b64encode(b"wav-data").decode("ascii")]}

    def fake_post(url: str, **kwargs) -> FakeResponse:
        request["url"] = url
        request.update(kwargs)
        return FakeResponse()

    monkeypatch.setattr(settings, "sarvam_api_key", "test-key")
    monkeypatch.setattr(settings, "sarvam_tts_model", "bulbul:v3")
    monkeypatch.setattr(tts.httpx, "post", fake_post)

    audio = tts.synthesize("Hello", "en-IN", "shubh")

    assert audio == b"wav-data"
    assert request["url"] == "https://api.sarvam.ai/text-to-speech"
    assert request["headers"]["api-subscription-key"] == "test-key"
    assert request["json"]["speaker"] == "shubh"
    assert request["json"]["model"] == "bulbul:v3"
    assert request["json"]["output_audio_codec"] == "wav"
    assert request["timeout"] == settings.sarvam_timeout_seconds


def test_synthesize_script_maps_each_turn_to_configured_voice(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[tuple[str, str, str]] = []
    monkeypatch.setattr(settings, "sarvam_voice_a", "shubh")
    monkeypatch.setattr(settings, "sarvam_voice_b", "priya")
    monkeypatch.setattr(tts, "split_text", lambda text, _limit=2400: [text])
    monkeypatch.setattr(
        tts,
        "synthesize",
        lambda text, language, speaker: calls.append((text, language, speaker))
        or b"wav",
    )
    monkeypatch.setattr(tts, "concat_wav", lambda chunks: b"combined")

    audio = tts.synthesize_script(
        [
            {"speaker": "A", "text": "First turn"},
            {"speaker": "B", "text": "Second turn"},
        ],
        "en-IN",
    )

    assert audio == b"combined"
    assert calls == [
        ("First turn", "en-IN", "shubh"),
        ("Second turn", "en-IN", "priya"),
    ]


def test_synthesize_retries_rate_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    attempts = 0

    class FakeResponse:
        def __init__(self, status_code: int):
            self.status_code = status_code
            self.is_success = status_code == 200

        def json(self) -> dict:
            return {"audios": [base64.b64encode(b"wav-data").decode("ascii")]}

    def fake_post(_url: str, **_kwargs) -> FakeResponse:
        nonlocal attempts
        attempts += 1
        return FakeResponse(429 if attempts == 1 else 200)

    monkeypatch.setattr(settings, "sarvam_api_key", "test-key")
    monkeypatch.setattr(tts.httpx, "post", fake_post)
    monkeypatch.setattr(tts.time, "sleep", lambda _seconds: None)

    assert tts.synthesize("Hello", "en-IN", "shubh") == b"wav-data"
    assert attempts == 2


def test_synthesize_returns_clear_error_for_bad_request(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class FakeResponse:
        status_code = 400
        is_success = False

        def json(self) -> dict:
            return {"error": {"message": "speaker is invalid"}}

    monkeypatch.setattr(settings, "sarvam_api_key", "test-key")
    monkeypatch.setattr(tts.httpx, "post", lambda *_args, **_kwargs: FakeResponse())

    with pytest.raises(RuntimeError, match="speaker is invalid"):
        tts.synthesize("Hello", "en-IN", "invalid")

