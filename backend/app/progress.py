from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from supabase import Client


def calculate_topic_progress(attempts: list[dict[str, Any]]) -> dict[str, Any]:
    recent_attempts = sorted(
        attempts,
        key=lambda attempt: _created_at(attempt["created_at"]),
        reverse=True,
    )[:10]
    attempt_count = len(recent_attempts)
    if not recent_attempts:
        return {"attempts": 0, "accuracy": 0.0, "status": "not_enough_data"}

    weights = [
        1.0 if attempt_count == 1 else 1.0 - 0.5 * index / (attempt_count - 1)
        for index in range(attempt_count)
    ]
    total_weight = sum(weights)
    weighted_correct = sum(
        weight * bool(attempt["is_correct"])
        for weight, attempt in zip(weights, recent_attempts)
    )
    weighted_accuracy = weighted_correct / total_weight * 100
    accuracy = round(weighted_accuracy, 2)

    if attempt_count < 4:
        status = "not_enough_data"
    elif weighted_accuracy < 50:
        status = "weak"
    elif weighted_accuracy <= 75:
        status = "average"
    else:
        status = "strong"
    return {"attempts": attempt_count, "accuracy": accuracy, "status": status}


def get_topic_progress(
    user_id: UUID,
    supabase: Client,
    subject_id: UUID | None = None,
) -> list[dict[str, Any]]:
    topic_query = (
        supabase.table("topics")
        .select("id,subject_id,name")
        .eq("user_id", str(user_id))
    )
    if subject_id is not None:
        topic_query = topic_query.eq("subject_id", str(subject_id))
    topic_rows = list(topic_query.execute().data or [])
    if not topic_rows:
        return []

    topic_ids = [str(topic["id"]) for topic in topic_rows]
    question_query = (
        supabase.table("quiz_questions")
        .select("id,topic_id")
        .eq("user_id", str(user_id))
        .in_("topic_id", topic_ids)
    )
    if subject_id is not None:
        question_query = question_query.eq("subject_id", str(subject_id))
    question_rows = list(question_query.execute().data or [])
    question_ids_by_topic: dict[str, list[str]] = {
        topic_id: [] for topic_id in topic_ids
    }
    for question in question_rows:
        question_ids_by_topic.setdefault(str(question["topic_id"]), []).append(
            str(question["id"])
        )

    progress_rows = []
    for topic in topic_rows:
        topic_id = str(topic["id"])
        question_ids = question_ids_by_topic[topic_id]
        attempts: list[dict[str, Any]] = []
        if question_ids:
            attempt_result = (
                supabase.table("quiz_attempts")
                .select("is_correct,created_at")
                .eq("user_id", str(user_id))
                .in_("question_id", question_ids)
                .order("created_at", desc=True)
                .limit(10)
                .execute()
            )
            attempts = list(attempt_result.data or [])
        progress_rows.append(
            {
                "topic_id": topic_id,
                "subject_id": str(topic["subject_id"]),
                "topic": str(topic["name"]),
                **calculate_topic_progress(attempts),
            }
        )
    return progress_rows


def get_weak_topics(
    user_id: UUID,
    supabase: Client,
    subject_id: UUID | None = None,
) -> list[dict[str, Any]]:
    return [
        topic
        for topic in get_topic_progress(user_id, supabase, subject_id)
        if topic["status"] == "weak"
    ]


def _created_at(value: Any) -> datetime:
    if isinstance(value, datetime):
        parsed = value
    elif isinstance(value, str):
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    else:
        raise ValueError("Attempt is missing a valid created_at timestamp")
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=timezone.utc)
    return parsed
