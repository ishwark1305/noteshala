import hashlib
import json
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator
from supabase import Client

from app import llm, tts
from app.config import settings
from app.db import get_supabase_client
from app.prompts import build_audio_script_prompt
from app.tools import (
    build_citations,
    gather_notes,
    run_asset_job,
    validate_chunk_ids,
)

LanguageCode = Literal[
    "bn-IN",
    "en-IN",
    "gu-IN",
    "hi-IN",
    "kn-IN",
    "ml-IN",
    "mr-IN",
    "od-IN",
    "pa-IN",
    "ta-IN",
    "te-IN",
]


class AudioRequest(BaseModel):
    subject_id: UUID
    topic_id: UUID | None = None
    source_ids: list[UUID] | None = None
    language_code: LanguageCode
    style: Literal["narrator", "friends"] = "narrator"
    length: Literal["short", "medium", "long"] = "short"


class AudioScriptTurn(BaseModel):
    speaker: Literal["A", "B"]
    text: str = Field(min_length=1)

    @field_validator("text")
    @classmethod
    def require_spoken_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Audio turn text must not be blank")
        return value


class AudioScript(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    turns: list[AudioScriptTurn] = Field(min_length=1)
    chunk_ids_used: list[str]

    @field_validator("title")
    @classmethod
    def require_title(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Audio title must not be blank")
        return value


def create_audio_script(
    chunks: list[dict[str, Any]],
    *,
    language_code: LanguageCode,
    style: Literal["narrator", "friends"],
    length: Literal["short", "medium", "long"],
) -> tuple[AudioScript, list[str]]:
    prompt = build_audio_script_prompt(
        chunks,
        language_code=language_code,
        style=style,
        length=length,
    )
    schema_hint = (
        '{"title":"string","turns":[{"speaker":{"enum":["A","B"]},"text":"string"}],'
        '"chunk_ids_used":["string"]}'
    )
    script = AudioScript.model_validate(llm.generate_json(prompt, schema_hint))

    speakers = {turn.speaker for turn in script.turns}
    if style == "narrator" and speakers != {"A"}:
        raise ValueError("Narrator scripts must use speaker A only")
    if style == "friends" and speakers != {"A", "B"}:
        raise ValueError("Friends scripts must include both speakers A and B")

    valid_ids = validate_chunk_ids(
        script.chunk_ids_used,
        chunks,
    )
    if not valid_ids:
        raise ValueError("Audio script did not cite any gathered notes")
    return script, valid_ids


def generate_audio_asset(
    asset_id: UUID,
    user_id: UUID,
    request: AudioRequest,
) -> None:
    supabase = get_supabase_client()
    chunks = gather_notes(
        user_id,
        request.subject_id,
        topic_id=request.topic_id,
        source_ids=request.source_ids,
    )
    script, valid_chunk_ids = create_audio_script(
        chunks,
        language_code=request.language_code,
        style=request.style,
        length=request.length,
    )
    script_chars = sum(len(turn.text) for turn in script.turns)
    if script_chars > settings.max_audio_chars:
        raise ValueError(
            f"Generated audio script exceeds the {settings.max_audio_chars} character limit"
        )

    citations = build_citations(user_id, valid_chunk_ids, supabase)
    voices = {
        "A": settings.sarvam_voice_a,
        "B": settings.sarvam_voice_b,
    }
    cache_key = _audio_cache_key(
        script,
        request.language_code,
        voices,
        settings.sarvam_tts_model,
    )
    storage_path = f"{user_id}/{request.subject_id}/{asset_id}.wav"
    storage = _get_storage(supabase)
    cached_path = _find_cached_audio(supabase, user_id, request.subject_id, cache_key)
    if cached_path is not None:
        audio_bytes = storage.download(cached_path)
    else:
        audio_bytes = tts.synthesize_script(
            [turn.model_dump() for turn in script.turns],
            request.language_code,
        )
    storage.upload(
        storage_path,
        audio_bytes,
        {"content-type": "audio/wav", "upsert": "false"},
    )

    content = {
        "title": script.title,
        "turns": [turn.model_dump() for turn in script.turns],
        "citations": citations,
        "cache_key": cache_key,
    }
    (
        supabase.table("study_assets")
        .update(
            {
                "title": script.title,
                "content": content,
                "chunk_ids": valid_chunk_ids,
                "storage_path": storage_path,
                "language_code": request.language_code,
            }
        )
        .eq("id", str(asset_id))
        .eq("user_id", str(user_id))
        .execute()
    )


def _audio_cache_key(
    script: AudioScript,
    language_code: str,
    voices: dict[str, str],
    model: str,
) -> str:
    cache_payload = {
        "turns": [turn.model_dump() for turn in script.turns],
        "language_code": language_code,
        "voices": voices,
        "model": model,
    }
    serialized = json.dumps(cache_payload, ensure_ascii=False, sort_keys=True)
    return hashlib.sha256(serialized.encode("utf-8")).hexdigest()


def _find_cached_audio(
    supabase: Client,
    user_id: UUID,
    subject_id: UUID,
    cache_key: str,
) -> str | None:
    result = (
        supabase.table("study_assets")
        .select("storage_path,content")
        .eq("user_id", str(user_id))
        .eq("subject_id", str(subject_id))
        .eq("kind", "audio")
        .eq("status", "ready")
        .execute()
    )
    for asset in result.data or []:
        content = asset.get("content")
        storage_path = asset.get("storage_path")
        if (
            isinstance(content, dict)
            and content.get("cache_key") == cache_key
            and isinstance(storage_path, str)
        ):
            return storage_path
    return None


def _get_storage(supabase: Client):
    if not settings.supabase_storage_bucket:
        raise RuntimeError("SUPABASE_STORAGE_BUCKET must be configured")
    return supabase.storage.from_(settings.supabase_storage_bucket)


def run_audio_job(asset_id: UUID, user_id: UUID, request: AudioRequest) -> None:
    run_asset_job(
        asset_id,
        lambda: generate_audio_asset(asset_id, user_id, request),
        user_id=user_id,
    )

