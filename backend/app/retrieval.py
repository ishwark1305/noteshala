from typing import Any
from uuid import UUID

from supabase import Client

from app.db import get_supabase_client
from app.llm import embed_texts

_VECTOR_MATCH_COUNT = 20
_KEYWORD_MATCH_COUNT = 20
_RRF_OFFSET = 60


def retrieve(
    user_id: UUID,
    subject_id: UUID,
    query: str,
    source_ids: list[UUID] | None = None,
    k: int = 5,
    vector_only: bool = False,
) -> tuple[list[dict[str, Any]], float]:
    if not query.strip():
        raise ValueError("Query cannot be empty")
    if k <= 0:
        raise ValueError("k must be greater than zero")

    embeddings = embed_texts([query])
    if len(embeddings) != 1:
        raise ValueError("Query embedding was not returned")
    query_embedding = embeddings[0]
    if len(query_embedding) != 768:
        raise ValueError("Query embedding must have 768 dimensions")

    supabase = get_supabase_client()
    common_params = {
        "p_user_id": str(user_id),
        "p_subject_id": str(subject_id),
        "p_source_ids": [str(source_id) for source_id in source_ids]
        if source_ids is not None
        else None,
        "match_count": _VECTOR_MATCH_COUNT,
    }
    vector_results = _execute_rpc(
        supabase,
        "match_chunks",
        {
            **common_params,
            "query_embedding": query_embedding,
        },
    )
    keyword_results = (
        []
        if vector_only
        else _execute_rpc(
            supabase,
            "match_chunks_fts",
            {
                **common_params,
                "query_text": query,
            },
        )
    )

    best_similarity = max(
        (float(row["similarity"]) for row in vector_results if row.get("similarity") is not None),
        default=0.0,
    )
    ranked_chunks = _merge_ranked_results(vector_results, keyword_results)[:k]
    if not ranked_chunks:
        return [], best_similarity

    source_names, topic_names = _fetch_metadata(
        supabase,
        user_id=user_id,
        subject_id=subject_id,
        chunks=ranked_chunks,
    )
    chunks = []
    for row in ranked_chunks:
        source_id = str(row["source_id"])
        if source_id not in source_names:
            raise ValueError("Retrieved chunk is missing its source record")
        topic_id = row.get("topic_id")
        chunks.append(
            {
                "id": str(row["id"]),
                "source_id": source_id,
                "file_name": source_names[source_id],
                "page_number": row.get("page_number"),
                "topic_name": topic_names.get(str(topic_id)) if topic_id else None,
                "text": row["chunk_text"],
            }
        )

    return chunks, best_similarity


def _execute_rpc(
    supabase: Client, function_name: str, parameters: dict[str, Any]
) -> list[dict[str, Any]]:
    response = supabase.rpc(function_name, parameters).execute()
    return list(response.data or [])


def _merge_ranked_results(
    vector_results: list[dict[str, Any]],
    keyword_results: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    chunks_by_id: dict[str, dict[str, Any]] = {}
    scores: dict[str, float] = {}

    for ranked_results in (vector_results, keyword_results):
        for rank, row in enumerate(ranked_results, start=1):
            chunk_id = str(row["id"])
            if chunk_id not in chunks_by_id:
                chunks_by_id[chunk_id] = dict(row)
                scores[chunk_id] = 0.0
            else:
                for key, value in row.items():
                    if key not in chunks_by_id[chunk_id] or chunks_by_id[chunk_id][key] is None:
                        chunks_by_id[chunk_id][key] = value
            scores[chunk_id] += 1 / (_RRF_OFFSET + rank)

    return [
        chunks_by_id[chunk_id]
        for chunk_id in sorted(
            scores,
            key=lambda item: (
                -scores[item],
                -float(chunks_by_id[item].get("similarity") or 0.0),
                item,
            ),
        )
    ]


def _fetch_metadata(
    supabase: Client,
    *,
    user_id: UUID,
    subject_id: UUID,
    chunks: list[dict[str, Any]],
) -> tuple[dict[str, str], dict[str, str]]:
    source_ids = list(dict.fromkeys(str(row["source_id"]) for row in chunks))
    topic_ids = list(
        dict.fromkeys(str(row["topic_id"]) for row in chunks if row.get("topic_id"))
    )

    source_result = (
        supabase.table("sources")
        .select("id,file_name")
        .eq("user_id", str(user_id))
        .in_("id", source_ids)
        .execute()
    )
    topic_result = None
    if topic_ids:
        topic_result = (
            supabase.table("topics")
            .select("id,name")
            .eq("user_id", str(user_id))
            .eq("subject_id", str(subject_id))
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
    return source_names, topic_names
