from copy import deepcopy
from datetime import date, timedelta
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field

_STATUS_WEIGHTS = {
    "weak": 4,
    "not_enough_data": 3,
    "average": 2,
    "strong": 1,
}


class PlanCreateRequest(BaseModel):
    subject_id: UUID
    exam_date: date
    daily_minutes: int = Field(gt=0)


class PlanTaskUpdate(BaseModel):
    task_id: str = Field(min_length=1)
    done: bool = True


def allocate_minutes_by_weight(
    topics: list[dict[str, Any]],
    total_minutes: int,
) -> list[dict[str, Any]]:
    if total_minutes < 0:
        raise ValueError("total_minutes cannot be negative")
    if not topics:
        if total_minutes:
            raise ValueError("Cannot allocate study time without topics")
        return []

    weights = [_topic_weight(topic) for topic in topics]
    weight_total = sum(weights)
    minutes = [total_minutes * weight // weight_total for weight in weights]
    remainder = total_minutes - sum(minutes)
    priority_order = sorted(
        range(len(topics)),
        key=lambda index: (-weights[index], index),
    )
    for index in priority_order[:remainder]:
        minutes[index] += 1
    return [
        {"topic": str(topic["topic"]), "minutes": minutes[index]}
        for index, topic in enumerate(topics)
    ]


def build_revision_plan(
    topics: list[dict[str, Any]],
    exam_date: date,
    daily_minutes: int,
    *,
    today: date | None = None,
) -> list[dict[str, Any]]:
    if daily_minutes < 1:
        raise ValueError("daily_minutes must be at least one")
    if not topics:
        raise ValueError("No topics are available to plan")
    today = today or date.today()
    days_until_exam = max(1, (exam_date - today).days)
    total_minutes = days_until_exam * daily_minutes
    plan = [
        {
            "date": (today + timedelta(days=day_index)).isoformat(),
            "tasks": [],
            "done": False,
        }
        for day_index in range(days_until_exam)
    ]
    remaining_by_day = [daily_minutes] * days_until_exam

    _schedule_final_revision(plan, remaining_by_day, daily_minutes)
    first_study_days = _schedule_weak_first_study(
        plan,
        remaining_by_day,
        topics,
    )
    _schedule_weak_reviews(
        plan,
        remaining_by_day,
        topics,
        first_study_days,
        daily_minutes,
    )

    available_study_minutes = sum(remaining_by_day)
    allocations = allocate_minutes_by_weight(topics, available_study_minutes)
    _schedule_study_blocks(
        plan,
        remaining_by_day,
        allocations,
        topics,
        daily_minutes,
    )

    scheduled_minutes = sum(
        task["minutes"] for day in plan for task in day["tasks"]
    )
    if scheduled_minutes != total_minutes:
        raise RuntimeError(
            "Scheduled study time does not match the available plan budget"
        )
    return plan


def mark_task_done(
    plan_json: list[dict[str, Any]],
    task_id: str,
    done: bool = True,
) -> list[dict[str, Any]]:
    updated_plan = deepcopy(plan_json)
    for day in updated_plan:
        for task in day["tasks"]:
            if task.get("id") == task_id:
                task["done"] = done
                day["done"] = bool(day["tasks"]) and all(
                    item.get("done", False) for item in day["tasks"]
                )
                return updated_plan
    raise ValueError("Plan task not found")


def _schedule_final_revision(
    plan: list[dict[str, Any]],
    remaining_by_day: list[int],
    daily_minutes: int,
) -> None:
    start_index = max(0, len(plan) - 2)
    for day_index in range(start_index, len(plan)):
        if daily_minutes == 1:
            _add_task(
                plan,
                day_index,
                "Light revision and mixed quiz",
                1,
                "quiz",
            )
            remaining_by_day[day_index] -= 1
            continue
        revision_minutes = max(1, daily_minutes // 4)
        quiz_minutes = max(1, daily_minutes // 4)
        _add_task(
            plan,
            day_index,
            "All topics",
            revision_minutes,
            "review",
        )
        _add_task(plan, day_index, "Mixed quiz", quiz_minutes, "quiz")
        remaining_by_day[day_index] -= revision_minutes + quiz_minutes


def _schedule_weak_first_study(
    plan: list[dict[str, Any]],
    remaining_by_day: list[int],
    topics: list[dict[str, Any]],
) -> dict[str, int]:
    weak_topics = sorted(
        (topic for topic in topics if topic["status"] == "weak"),
        key=lambda topic: str(topic["topic"]).casefold(),
    )
    first_study_days: dict[str, int] = {}
    for topic in weak_topics:
        topic_name = str(topic["topic"])
        for day_index, available_minutes in enumerate(remaining_by_day):
            if available_minutes < 1:
                continue
            _add_task(plan, day_index, topic_name, 1, "study")
            remaining_by_day[day_index] -= 1
            first_study_days[topic_name] = day_index
            break
    return first_study_days


def _schedule_weak_reviews(
    plan: list[dict[str, Any]],
    remaining_by_day: list[int],
    topics: list[dict[str, Any]],
    first_study_days: dict[str, int],
    daily_minutes: int,
) -> None:
    review_minutes = max(1, min(10, daily_minutes // 6))
    for topic in topics:
        topic_name = str(topic["topic"])
        if topic["status"] != "weak" or topic_name not in first_study_days:
            continue
        first_study_day = first_study_days[topic_name]
        for offset in (1, 3, 7):
            review_day = first_study_day + offset
            if review_day >= len(plan):
                continue
            available_minutes = remaining_by_day[review_day]
            if available_minutes < 1:
                continue
            minutes = min(review_minutes, available_minutes)
            _add_task(plan, review_day, topic_name, minutes, "review")
            remaining_by_day[review_day] -= minutes


def _schedule_study_blocks(
    plan: list[dict[str, Any]],
    remaining_by_day: list[int],
    allocations: list[dict[str, Any]],
    topics: list[dict[str, Any]],
    daily_minutes: int,
) -> None:
    topic_by_name = {str(topic["topic"]): topic for topic in topics}
    remaining_by_topic = {
        allocation["topic"]: allocation["minutes"] for allocation in allocations
    }
    ordered_topics = sorted(
        remaining_by_topic,
        key=lambda name: (-_topic_weight(topic_by_name[name]), name.casefold()),
    )
    block_size = max(1, min(30, daily_minutes))
    for day_index, available in enumerate(remaining_by_day):
        while available > 0 and any(remaining_by_topic.values()):
            progress = False
            rotation = day_index % len(ordered_topics)
            daily_order = ordered_topics[rotation:] + ordered_topics[:rotation]
            for topic_name in daily_order:
                topic_minutes = remaining_by_topic[topic_name]
                if topic_minutes < 1 or available < 1:
                    continue
                minutes = min(block_size, topic_minutes, available)
                _add_task(plan, day_index, topic_name, minutes, "study")
                remaining_by_topic[topic_name] -= minutes
                available -= minutes
                progress = True
                if available == 0:
                    break
            if not progress:
                break


def _add_task(
    plan: list[dict[str, Any]],
    day_index: int,
    topic: str,
    minutes: int,
    task_type: str,
) -> None:
    day = plan[day_index]
    task_id = f"d{day_index + 1}-t{len(day['tasks']) + 1}"
    day["tasks"].append(
        {
            "id": task_id,
            "topic": topic,
            "minutes": minutes,
            "type": task_type,
            "done": False,
        }
    )


def _topic_weight(topic: dict[str, Any]) -> int:
    status_value = str(topic.get("status", ""))
    try:
        return _STATUS_WEIGHTS[status_value]
    except KeyError as error:
        raise ValueError(f"Unknown topic status: {status_value}") from error
