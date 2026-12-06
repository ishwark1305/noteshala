import logging
import math
from collections import defaultdict
from typing import Any, Callable
from uuid import UUID

from supabase import Client

from app.config import settings
from app.db import get_supabase_client
from app.security import scrub_api_secrets

logger = logging.getLogger(__name__)


class NotEnoughNotes(ValueError):
    def __init__(self) -> None:
        super().__init__("Not enough notes on this topic.")


def gather_notes(
    user_id: UUID,
    subject_id: UUID,
    topic_id: UUID | None = None,
    source_ids: list[UUID] | None = None,
    max_chars: int = 12_000,
) -> list[dict[str, Any]]:
    if max_chars <= 0:
        raise ValueError("max_chars must be greater than zero")

    supabase = get_supabase_client()
    query = (
        supabase.table("chunks")
        .select("id,source_id,topic_id,chunk_index,page_number,chunk_text")
        .eq("user_id", str(user_id))
        .eq("subject_id", str(subject_id))
    )
    if topic_id is not None:
        query = query.eq("topic_id", str(topic_id))
    if source_ids is not None:
        query = query.in_("source_id", [str(source_id) for source_id in source_ids])
    result = (
        query.order("source_id")
        .order("page_number")
        .order("chunk_index")
        .execute()
    )
    chunk_rows = list(result.data or [])
    if not chunk_rows:
        raise NotEnoughNotes()

    source_names, topic_names = _fetch_note_metadata(
        supabase, user_id, subject_id, chunk_rows
    )
    enriched_chunks = []
    for row in chunk_rows:
        source_id = str(row["source_id"])
        if source_id not in source_names:
            raise ValueError("A gathered note is missing its source record")
        topic_id_value = row.get("topic_id")
        enriched_chunks.append(
            {
                "id": str(row["id"]),
                "source_id": source_id,
                "topic_id": str(topic_id_value) if topic_id_value else None,
                "chunk_index": row["chunk_index"],
                "text": str(row["chunk_text"]),
                "page": row.get("page_number"),
                "file_name": source_names[source_id],
                "topic": (
                    topic_names.get(str(topic_id_value)) if topic_id_value else None
                ),
            }
        )

    capped_chunks = _select_evenly(enriched_chunks, max_chars)
    if sum(len(chunk["text"]) for chunk in capped_chunks) < settings.min_tool_chars:
        raise NotEnoughNotes()
    return [
        {
            "id": chunk["id"],
            "text": chunk["text"],
            "page": chunk["page"],
            "file_name": chunk["file_name"],
            "topic": chunk["topic"],
            "source_id": chunk["source_id"],
        }
        for chunk in capped_chunks
    ]


def validate_chunk_ids(
    returned_ids: list[str | UUID], gathered_chunks: list[dict[str, Any]]
) -> list[str]:
    gathered_ids = {str(chunk["id"]) for chunk in gathered_chunks}
    valid_ids: list[str] = []
    for returned_id in returned_ids:
        chunk_id = str(returned_id)
        if chunk_id in gathered_ids and chunk_id not in valid_ids:
            valid_ids.append(chunk_id)
    return valid_ids


def build_citations(
    user_id: UUID,
    valid_ids: list[str | UUID],
    supabase: Client | None = None,
) -> list[dict[str, Any]]:
    normalized_ids = _valid_uuid_strings(valid_ids)
    if not normalized_ids:
        return []

    client = supabase if supabase is not None else get_supabase_client()
    chunk_result = (
        client.table("chunks")
        .select("id,source_id,page_number,topic_id")
        .eq("user_id", str(user_id))
        .in_("id", normalized_ids)
        .execute()
    )
    chunks = list(chunk_result.data or [])
    if not chunks:
        return []

    source_ids = list(dict.fromkeys(str(row["source_id"]) for row in chunks))
    topic_ids = list(
        dict.fromkeys(str(row["topic_id"]) for row in chunks if row.get("topic_id"))
    )
    source_result = (
        client.table("sources")
        .select("id,file_name")
        .eq("user_id", str(user_id))
        .in_("id", source_ids)
        .execute()
    )
    topic_result = None
    if topic_ids:
        topic_result = (
            client.table("topics")
            .select("id,name")
            .eq("user_id", str(user_id))
            .in_("id", topic_ids)
            .execute()
        )

    source_names = {
        str(row["id"]): str(row["file_name"]) for row in source_result.data or []
    }
    topic_names = {
        str(row["id"]): str(row["name"])
        for row in (topic_result.data if topic_result else [])
    }
    chunks_by_id = {str(row["id"]): row for row in chunks}

    citations = []
    for chunk_id in normalized_ids:
        chunk = chunks_by_id.get(chunk_id)
        if chunk is None:
            continue
        source_id = str(chunk["source_id"])
        if source_id not in source_names:
            raise ValueError("A cited note is missing its source record")
        topic_id_value = chunk.get("topic_id")
        citations.append(
            {
                "chunk_id": chunk_id,
                "source_id": source_id,
                "file_name": source_names[source_id],
                "page": chunk.get("page_number"),
                "topic": topic_names.get(str(topic_id_value))
                if topic_id_value
                else None,
            }
        )
    return citations


def run_asset_job(
    asset_id: UUID,
    fn: Callable[[], Any],
    user_id: UUID | None = None,
) -> None:
    supabase = get_supabase_client()
    query = (
        supabase.table("study_assets")
        .select("id,user_id")
        .eq("id", str(asset_id))
    )
    if user_id is not None:
        query = query.eq("user_id", str(user_id))
    result = query.execute()
    if not result.data:
        raise ValueError("Study asset not found")
    asset_user_id = UUID(str(result.data[0]["user_id"]))

    _update_asset_status(
        supabase,
        asset_id,
        asset_user_id,
        status_value="processing",
        error_message=None,
    )
    try:
        fn()
    except Exception as error:
        error_message = _short_error(error)
        _update_asset_status(
            supabase,
            asset_id,
            asset_user_id,
            status_value="failed",
            error_message=error_message,
        )
        logger.error(
            "Study asset job failed for %s: %s", asset_id, error_message
        )
        return

    _update_asset_status(
        supabase,
        asset_id,
        asset_user_id,
        status_value="ready",
        error_message=None,
    )


def _fetch_note_metadata(
    supabase: Client,
    user_id: UUID,
    subject_id: UUID,
    chunks: list[dict[str, Any]],
) -> tuple[dict[str, str], dict[str, str]]:
    source_ids = list(dict.fromkeys(str(row["source_id"]) for row in chunks))
    topic_ids = list(
        dict.fromkeys(str(row["topic_id"]) for row in chunks if row.get("topic_id"))
    )
    sources = (
        supabase.table("sources")
        .select("id,file_name")
        .eq("user_id", str(user_id))
        .in_("id", source_ids)
        .execute()
    )
    topics = None
    if topic_ids:
        topics = (
            supabase.table("topics")
            .select("id,name")
            .eq("user_id", str(user_id))
            .eq("subject_id", str(subject_id))
            .in_("id", topic_ids)
            .execute()
        )
    return (
        {str(row["id"]): str(row["file_name"]) for row in sources.data or []},
        {
            str(row["id"]): str(row["name"])
            for row in (topics.data if topics else [])
        },
    )


def _select_evenly(
    chunks: list[dict[str, Any]], max_chars: int
) -> list[dict[str, Any]]:
    groups: dict[tuple[str, str | None], list[dict[str, Any]]] = defaultdict(list)
    for chunk in chunks:
        groups[(chunk["source_id"], chunk["topic_id"])].append(chunk)

    selected: dict[str, dict[str, Any]] = {}
    consumed: dict[str, int] = {}
    total_chars = 0
    group_values = list(groups.values())
    target_per_group = math.ceil(max_chars / len(group_values))

    for group in group_values:
        budget = min(target_per_group, max_chars - total_chars)
        used = _consume_group(group, budget, selected, consumed)
        total_chars += used

    while total_chars < max_chars:
        active_groups = [
            group
            for group in group_values
            if any(consumed.get(str(chunk["id"]), 0) < len(chunk["text"]) for chunk in group)
        ]
        if not active_groups:
            break
        share = math.ceil((max_chars - total_chars) / len(active_groups))
        progress = 0
        for group in active_groups:
            used = _consume_group(group, share, selected, consumed)
            total_chars += used
            progress += used
            if total_chars >= max_chars:
                break
        if progress == 0:
            break

    return sorted(
        selected.values(),
        key=lambda chunk: (
            chunk["source_id"],
            chunk["page"] if chunk["page"] is not None else 0,
            chunk["chunk_index"],
        ),
    )


def _consume_group(
    group: list[dict[str, Any]],
    budget: int,
    selected: dict[str, dict[str, Any]],
    consumed: dict[str, int],
) -> int:
    used = 0
    for chunk in group:
        chunk_id = str(chunk["id"])
        offset = consumed.get(chunk_id, 0)
        remaining = len(chunk["text"]) - offset
        if remaining <= 0 or budget <= 0:
            continue
        take = min(remaining, budget)
        selected_chunk = selected.get(chunk_id)
        if selected_chunk is None:
            selected_chunk = {
                **chunk,
                "text": chunk["text"][:take],
            }
            selected[chunk_id] = selected_chunk
        else:
            selected_chunk["text"] += chunk["text"][offset : offset + take]
        consumed[chunk_id] = offset + take
        used += take
        budget -= take
    return used


def _valid_uuid_strings(values: list[str | UUID]) -> list[str]:
    valid: list[str] = []
    for value in values:
        try:
            normalized = str(UUID(str(value)))
        except ValueError:
            continue
        if normalized not in valid:
            valid.append(normalized)
    return valid


def _update_asset_status(
    supabase: Client,
    asset_id: UUID,
    user_id: UUID,
    *,
    status_value: str,
    error_message: str | None,
) -> None:
    (
        supabase.table("study_assets")
        .update({"status": status_value, "error_message": error_message})
        .eq("id", str(asset_id))
        .eq("user_id", str(user_id))
        .execute()
    )


def _short_error(error: Exception) -> str:
    message = scrub_api_secrets(
        str(error).strip().splitlines()[0] if str(error).strip() else ""
    )
    return (message or type(error).__name__)[:300]
