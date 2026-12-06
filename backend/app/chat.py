import json
from typing import Any, Literal
from uuid import UUID

from fastapi import HTTPException
from pydantic import BaseModel
from supabase import Client

from app.config import settings
from app.llm import generate_json
from app.prompts import build_chat_prompt, build_chat_repair_prompt
from app.retrieval import retrieve
from app.security import check_input, log_security_event, scrub_pii

REFUSAL_TEXT = "I could not find this in your selected notes."
_ANSWER_SCHEMA = (
    '{"answerable": true, "answer": "string", '
    '"confidence": "high|medium|low", "chunk_ids_used": ["uuid"], '
    '"follow_up_questions": ["string", "string"]}'
)


class ChatRequest(BaseModel):
    subject_id: UUID
    question: str
    source_ids: list[UUID] | None = None
    answer_format: Literal["default", "2_marks", "5_marks", "10_marks"] = "default"


class ChatClearRequest(BaseModel):
    subject_id: UUID


def send_message(
    user_id: UUID,
    payload: ChatRequest,
    supabase: Client,
    *,
    vector_only: bool = False,
    relevance_min: float | None = None,
) -> dict[str, Any]:
    try:
        check_input(payload.question)
    except HTTPException as error:
        detail = f"{error.detail} Input: {scrub_pii(payload.question)[:1000]}"
        log_security_event(
            user_id,
            "chat_input_blocked",
            detail,
            supabase=supabase,
        )
        raise

    chunks, best_similarity = retrieve(
        user_id=user_id,
        subject_id=payload.subject_id,
        query=payload.question,
        source_ids=payload.source_ids,
        vector_only=vector_only,
    )
    threshold = settings.relevance_min if relevance_min is None else relevance_min
    if not chunks or best_similarity < threshold:
        response = _refusal()
        _save_messages(supabase, user_id, payload, response)
        return response

    prompt = build_chat_prompt(payload.question, payload.answer_format, chunks)
    answer_data = _generate_answer(prompt)
    retrieved_by_id = {str(chunk["id"]): chunk for chunk in chunks}
    valid_chunk_ids = list(
        dict.fromkeys(
            chunk_id
            for chunk_id in answer_data["chunk_ids_used"]
            if chunk_id in retrieved_by_id
        )
    )
    if not answer_data["answerable"] or not valid_chunk_ids:
        response = _refusal()
        _save_messages(supabase, user_id, payload, response)
        return response

    sources = [_citation(retrieved_by_id[chunk_id]) for chunk_id in valid_chunk_ids]
    response = {
        "answer": answer_data["answer"],
        "answerable": True,
        "confidence": answer_data["confidence"],
        "sources": sources,
        "follow_up_questions": answer_data["follow_up_questions"],
    }
    _save_messages(supabase, user_id, payload, response)
    return response


def _generate_answer(prompt: str) -> dict[str, Any]:
    try:
        return _parse_answer(generate_json(prompt, _ANSWER_SCHEMA))
    except (TypeError, ValueError, json.JSONDecodeError):
        repaired = build_chat_repair_prompt(prompt)
        return _parse_answer(generate_json(repaired, _ANSWER_SCHEMA))


def _parse_answer(raw: Any) -> dict[str, Any]:
    if isinstance(raw, str):
        raw = json.loads(raw)
    if not isinstance(raw, dict):
        raise ValueError("Chat response must be a JSON object")

    answerable = raw.get("answerable")
    answer = raw.get("answer")
    confidence = raw.get("confidence")
    chunk_ids = raw.get("chunk_ids_used")
    follow_up_questions = raw.get("follow_up_questions")
    if not isinstance(answerable, bool):
        raise ValueError("Chat response has invalid answerable value")
    if not isinstance(answer, str) or (answerable and not answer.strip()):
        raise ValueError("Chat response has invalid answer")
    if confidence not in {"high", "medium", "low"}:
        raise ValueError("Chat response has invalid confidence")
    if not isinstance(chunk_ids, list) or not all(
        isinstance(chunk_id, str) for chunk_id in chunk_ids
    ):
        raise ValueError("Chat response has invalid chunk IDs")
    if (
        not isinstance(follow_up_questions, list)
        or len(follow_up_questions) != 2
        or not all(isinstance(question, str) for question in follow_up_questions)
    ):
        raise ValueError("Chat response must contain two follow-up questions")

    return {
        "answerable": answerable,
        "answer": answer,
        "confidence": confidence,
        "chunk_ids_used": chunk_ids,
        "follow_up_questions": follow_up_questions,
    }


def _citation(chunk: dict[str, Any]) -> dict[str, Any]:
    return {
        "source_id": str(chunk["source_id"]),
        "file_name": chunk["file_name"],
        "page_number": chunk["page_number"],
        "topic": chunk.get("topic_name"),
    }


def _refusal() -> dict[str, Any]:
    return {
        "answer": REFUSAL_TEXT,
        "answerable": False,
        "confidence": "low",
        "sources": [],
        "follow_up_questions": [],
    }


def _save_messages(
    supabase: Client,
    user_id: UUID,
    payload: ChatRequest,
    response: dict[str, Any],
) -> None:
    supabase.table("chat_messages").insert(
        [
            {
                "user_id": str(user_id),
                "subject_id": str(payload.subject_id),
                "role": "user",
                "content": payload.question,
                "citations": [],
            },
            {
                "user_id": str(user_id),
                "subject_id": str(payload.subject_id),
                "role": "assistant",
                "content": response["answer"],
                "citations": response["sources"],
            },
        ]
    ).execute()
