from collections import Counter
from typing import Any
from uuid import UUID

from fastapi import HTTPException, status
from pydantic import BaseModel, Field
from supabase import Client

from app.llm import generate_json
from app.prompts import build_quiz_prompt

_QUESTION_SCHEMA = (
    '{"questions":[{"question_text":"string","options":["A","B","C","D"],'
    '"correct_answer":"one option","explanation":"string",'
    '"difficulty":"easy|medium|hard","chunk_ids_used":["chunk uuid"]}]}'
)


class QuizGenerateRequest(BaseModel):
    subject_id: UUID
    topic_id: UUID | None = None
    n: int = Field(default=5, ge=1, le=10)


class QuizSubmitRequest(BaseModel):
    question_id: UUID
    selected_answer: str
    time_taken_seconds: int = Field(ge=0)


def generate_quiz(
    user_id: UUID, payload: QuizGenerateRequest, supabase: Client
) -> list[dict[str, Any]]:
    topic_rows = _get_topics(supabase, user_id, payload.subject_id, payload.topic_id)
    if payload.topic_id is not None and not topic_rows:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Topic not found")

    sample_limit = payload.n * 3
    chunk_groups = [
        _get_topic_chunks(
            supabase,
            user_id,
            payload.subject_id,
            UUID(str(topic["id"])),
            sample_limit,
        )
        for topic in topic_rows
    ]
    samples = _round_robin_chunks(chunk_groups, sample_limit)
    if not samples and payload.topic_id is None:
        samples = _get_subject_chunks(
            supabase, user_id, payload.subject_id, sample_limit
        )
    if not samples:
        return []

    llm_response = generate_json(
        build_quiz_prompt(samples, payload.n),
        _QUESTION_SCHEMA,
    )
    if not isinstance(llm_response, dict) or not isinstance(
        llm_response.get("questions"), list
    ):
        raise ValueError("Quiz generation returned an invalid response")

    chunk_by_id = {str(chunk["id"]): chunk for chunk in samples}
    valid_questions = [
        question
        for question in llm_response["questions"][: payload.n]
        if _is_valid_question(question, chunk_by_id)
    ]
    if not valid_questions:
        return []

    rows = [
        _stored_question(
            question,
            user_id=user_id,
            subject_id=payload.subject_id,
            requested_topic_id=payload.topic_id,
            chunk_by_id=chunk_by_id,
        )
        for question in valid_questions
    ]
    result = supabase.table("quiz_questions").insert(rows).execute()
    if len(result.data or []) != len(rows):
        raise RuntimeError("Quiz questions were not fully stored")
    return [_public_question(row) for row in result.data]


def submit_answer(
    user_id: UUID, payload: QuizSubmitRequest, supabase: Client
) -> dict[str, Any]:
    result = (
        supabase.table("quiz_questions")
        .select("id,correct_answer,explanation")
        .eq("id", str(payload.question_id))
        .eq("user_id", str(user_id))
        .execute()
    )
    if not result.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Quiz question not found",
        )

    question = result.data[0]
    is_correct = payload.selected_answer == question["correct_answer"]
    supabase.table("quiz_attempts").insert(
        {
            "user_id": str(user_id),
            "question_id": str(payload.question_id),
            "selected_answer": payload.selected_answer,
            "is_correct": is_correct,
            "time_taken_seconds": payload.time_taken_seconds,
        }
    ).execute()
    return {
        "is_correct": is_correct,
        "correct_answer": question["correct_answer"],
        "explanation": question["explanation"],
    }


def quiz_results(
    user_id: UUID, subject_id: UUID, supabase: Client
) -> dict[str, Any]:
    question_result = (
        supabase.table("quiz_questions")
        .select("id,topic_id")
        .eq("user_id", str(user_id))
        .eq("subject_id", str(subject_id))
        .execute()
    )
    questions = list(question_result.data or [])
    question_by_id = {str(question["id"]): question for question in questions}
    attempts: list[dict[str, Any]] = []
    if question_by_id:
        attempt_result = (
            supabase.table("quiz_attempts")
            .select("question_id,is_correct")
            .eq("user_id", str(user_id))
            .in_("question_id", list(question_by_id))
            .execute()
        )
        attempts = list(attempt_result.data or [])

    topic_ids = list(
        dict.fromkeys(
            str(question["topic_id"])
            for question in questions
            if question.get("topic_id")
        )
    )
    topic_names = _get_topic_names(supabase, user_id, subject_id, topic_ids)
    counts_by_topic: dict[str, list[bool]] = {}
    for question in questions:
        topic_id = question.get("topic_id")
        key = str(topic_id) if topic_id else "uncategorized"
        counts_by_topic.setdefault(key, [])
    for attempt in attempts:
        topic_id = question_by_id[str(attempt["question_id"])].get("topic_id")
        key = str(topic_id) if topic_id else "uncategorized"
        counts_by_topic.setdefault(key, []).append(bool(attempt["is_correct"]))

    topic_results = []
    for topic_id, answers in counts_by_topic.items():
        correct = sum(answers)
        topic_results.append(
            {
                "topic_id": None if topic_id == "uncategorized" else topic_id,
                "topic": topic_names.get(topic_id, "Uncategorized"),
                "attempts": len(answers),
                "correct": correct,
                "accuracy": _accuracy(correct, len(answers)),
            }
        )

    total_correct = sum(bool(attempt["is_correct"]) for attempt in attempts)
    return {
        "subject_id": str(subject_id),
        "attempts": len(attempts),
        "correct": total_correct,
        "accuracy": _accuracy(total_correct, len(attempts)),
        "topics": topic_results,
    }


def _get_topics(
    supabase: Client,
    user_id: UUID,
    subject_id: UUID,
    topic_id: UUID | None,
) -> list[dict[str, Any]]:
    query = (
        supabase.table("topics")
        .select("id,name")
        .eq("user_id", str(user_id))
        .eq("subject_id", str(subject_id))
    )
    if topic_id is not None:
        query = query.eq("id", str(topic_id))
    result = query.execute()
    return list(result.data or [])


def _get_topic_chunks(
    supabase: Client,
    user_id: UUID,
    subject_id: UUID,
    topic_id: UUID,
    limit: int,
) -> list[dict[str, Any]]:
    result = (
        supabase.table("chunks")
        .select("id,topic_id,chunk_index,chunk_text")
        .eq("user_id", str(user_id))
        .eq("subject_id", str(subject_id))
        .eq("topic_id", str(topic_id))
        .order("chunk_index")
        .limit(limit)
        .execute()
    )
    return list(result.data or [])


def _get_subject_chunks(
    supabase: Client, user_id: UUID, subject_id: UUID, limit: int
) -> list[dict[str, Any]]:
    result = (
        supabase.table("chunks")
        .select("id,topic_id,chunk_index,chunk_text")
        .eq("user_id", str(user_id))
        .eq("subject_id", str(subject_id))
        .order("chunk_index")
        .limit(limit)
        .execute()
    )
    return list(result.data or [])


def _round_robin_chunks(
    groups: list[list[dict[str, Any]]], limit: int
) -> list[dict[str, Any]]:
    sampled: list[dict[str, Any]] = []
    depth = 0
    while len(sampled) < limit and any(depth < len(group) for group in groups):
        for group in groups:
            if depth < len(group):
                sampled.append(group[depth])
                if len(sampled) == limit:
                    break
        depth += 1
    return sampled


def _is_valid_question(
    question: Any, available_chunks: dict[str, dict[str, Any]]
) -> bool:
    if not isinstance(question, dict):
        return False
    question_text = question.get("question_text")
    options = question.get("options")
    correct_answer = question.get("correct_answer")
    explanation = question.get("explanation")
    difficulty = question.get("difficulty")
    chunk_ids = question.get("chunk_ids_used")
    if not isinstance(question_text, str) or not question_text.strip():
        return False
    if (
        not isinstance(options, list)
        or len(options) != 4
        or not all(isinstance(option, str) and option.strip() for option in options)
        or len({option.casefold() for option in options}) != 4
    ):
        return False
    if not isinstance(correct_answer, str) or correct_answer not in options:
        return False
    if not isinstance(explanation, str) or not explanation.strip():
        return False
    if not isinstance(difficulty, str) or not difficulty.strip():
        return False
    if (
        not isinstance(chunk_ids, list)
        or not chunk_ids
        or not all(isinstance(chunk_id, str) for chunk_id in chunk_ids)
        or not all(chunk_id in available_chunks for chunk_id in chunk_ids)
    ):
        return False
    return True


def _stored_question(
    question: dict[str, Any],
    *,
    user_id: UUID,
    subject_id: UUID,
    requested_topic_id: UUID | None,
    chunk_by_id: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    chunk_ids = list(dict.fromkeys(question["chunk_ids_used"]))
    topic_id = requested_topic_id
    if topic_id is None:
        cited_topic_ids = [
            str(chunk_by_id[chunk_id]["topic_id"])
            for chunk_id in chunk_ids
            if chunk_by_id[chunk_id].get("topic_id")
        ]
        if cited_topic_ids:
            topic_id = UUID(Counter(cited_topic_ids).most_common(1)[0][0])
    return {
        "user_id": str(user_id),
        "subject_id": str(subject_id),
        "topic_id": str(topic_id) if topic_id else None,
        "chunk_ids": chunk_ids,
        "question_text": question["question_text"].strip(),
        "options": question["options"],
        "correct_answer": question["correct_answer"],
        "explanation": question["explanation"].strip(),
        "difficulty": question["difficulty"].strip().lower(),
    }


def _public_question(question: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(question["id"]),
        "topic_id": str(question["topic_id"]) if question.get("topic_id") else None,
        "question_text": question["question_text"],
        "options": question["options"],
        "difficulty": question["difficulty"],
    }


def _get_topic_names(
    supabase: Client,
    user_id: UUID,
    subject_id: UUID,
    topic_ids: list[str],
) -> dict[str, str]:
    if not topic_ids:
        return {}
    result = (
        supabase.table("topics")
        .select("id,name")
        .eq("user_id", str(user_id))
        .eq("subject_id", str(subject_id))
        .in_("id", topic_ids)
        .execute()
    )
    return {str(row["id"]): str(row["name"]) for row in result.data or []}


def _accuracy(correct: int, total: int) -> float:
    return round(correct / total * 100, 2) if total else 0.0
