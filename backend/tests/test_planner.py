from datetime import date, timedelta

import pytest

from app.planner import (
    allocate_minutes_by_weight,
    build_revision_plan,
    mark_task_done,
)


def _topic(name: str, status: str) -> dict[str, str]:
    return {"topic": name, "status": status}


def _minutes_by_day(plan: list[dict]) -> list[int]:
    return [
        sum(task["minutes"] for task in day["tasks"])
        for day in plan
    ]


def test_weighted_minutes_follow_topic_priority() -> None:
    allocations = allocate_minutes_by_weight(
        [
            _topic("Weak", "weak"),
            _topic("Unknown", "not_enough_data"),
            _topic("Average", "average"),
            _topic("Strong", "strong"),
        ],
        90,
    )

    assert [item["minutes"] for item in allocations] == [36, 27, 18, 9]


def test_exam_tomorrow_produces_one_day_within_budget() -> None:
    today = date(2026, 6, 1)
    plan = build_revision_plan(
        [_topic("Databases", "weak"), _topic("Networks", "average")],
        today + timedelta(days=1),
        60,
        today=today,
    )

    assert len(plan) == 1
    assert plan[0]["date"] == today.isoformat()
    assert _minutes_by_day(plan) == [60]
    assert any(task["type"] == "quiz" for task in plan[0]["tasks"])
    assert not any(
        task["type"] == "review" and task["topic"] == "Databases"
        for task in plan[0]["tasks"]
    )


def test_thirty_day_plan_places_weak_reviews_after_first_study() -> None:
    today = date(2026, 6, 1)
    plan = build_revision_plan(
        [_topic("Databases", "weak"), _topic("Networks", "average")],
        today + timedelta(days=30),
        60,
        today=today,
    )

    assert len(plan) == 30
    first_study_day = next(
        index
        for index, day in enumerate(plan)
        if any(
            task["topic"] == "Databases" and task["type"] == "study"
            for task in day["tasks"]
        )
    )
    review_days = {
        index
        for index, day in enumerate(plan)
        if any(
            task["topic"] == "Databases" and task["type"] == "review"
            for task in day["tasks"]
        )
    }

    assert {first_study_day + offset for offset in (1, 3, 7)} <= review_days
    assert plan[-1]["date"] == (today + timedelta(days=29)).isoformat()


def test_no_weak_topics_gets_final_revision_and_mixed_quiz() -> None:
    today = date(2026, 6, 1)
    plan = build_revision_plan(
        [_topic("Databases", "average"), _topic("Networks", "strong")],
        today + timedelta(days=10),
        45,
        today=today,
    )

    assert not any(
        task["type"] == "review"
        and task["topic"] in {"Databases", "Networks"}
        for day in plan
        for task in day["tasks"]
    )
    assert any(
        task["topic"] == "All topics" and task["type"] == "review"
        for task in plan[-2]["tasks"]
    )
    assert any(task["topic"] == "Mixed quiz" for task in plan[-1]["tasks"])


@pytest.mark.parametrize("daily_minutes", [1, 5, 30, 60])
def test_plan_never_exceeds_daily_minutes(daily_minutes: int) -> None:
    today = date(2026, 6, 1)
    topics = [
        _topic("Databases", "weak"),
        _topic("Networks", "weak"),
        _topic("Operating Systems", "not_enough_data"),
        _topic("Algorithms", "average"),
        _topic("Math", "strong"),
    ]
    plan = build_revision_plan(
        topics,
        today + timedelta(days=30),
        daily_minutes,
        today=today,
    )

    assert all(minutes <= daily_minutes for minutes in _minutes_by_day(plan))
    assert sum(_minutes_by_day(plan)) == 30 * daily_minutes


def test_mark_task_done_updates_task_and_day_without_mutating_input() -> None:
    original = build_revision_plan(
        [_topic("Databases", "average")],
        date(2026, 6, 2),
        30,
        today=date(2026, 6, 1),
    )
    task_id = original[0]["tasks"][0]["id"]

    updated = mark_task_done(original, task_id)

    assert updated[0]["tasks"][0]["done"] is True
    assert original[0]["tasks"][0]["done"] is False
    for task in original[0]["tasks"]:
        updated = mark_task_done(updated, task["id"])
    assert updated[0]["done"] is True
