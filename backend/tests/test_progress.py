from datetime import datetime, timedelta, timezone

from app.progress import calculate_topic_progress


def _attempts(correctness: list[bool]) -> list[dict]:
    now = datetime.now(timezone.utc)
    return [
        {
            "is_correct": is_correct,
            "created_at": (now - timedelta(minutes=index)).isoformat(),
        }
        for index, is_correct in enumerate(correctness)
    ]


def test_fewer_than_four_attempts_is_not_enough_data() -> None:
    progress = calculate_topic_progress(_attempts([True, True, True]))

    assert progress["attempts"] == 3
    assert progress["accuracy"] == 100
    assert progress["status"] == "not_enough_data"


def test_accuracy_thresholds_classify_weak_average_and_strong() -> None:
    weak = calculate_topic_progress(_attempts([False, False, False, False]))
    average = calculate_topic_progress(_attempts([True, True, False, False]))
    strong = calculate_topic_progress(_attempts([True, True, True, False]))

    assert weak["status"] == "weak"
    assert average["status"] == "average"
    assert strong["status"] == "strong"


def test_newer_attempts_have_more_weight_than_older_attempts() -> None:
    recent_success = calculate_topic_progress(
        _attempts([True] * 5 + [False] * 5)
    )
    older_success = calculate_topic_progress(
        _attempts([False] * 5 + [True] * 5)
    )

    assert recent_success["accuracy"] > older_success["accuracy"]
    assert recent_success["status"] == "average"
    assert older_success["status"] == "weak"

