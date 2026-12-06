import json

import pytest

from evals import run_eval


def test_questions_template_has_three_samples_per_category() -> None:
    questions = run_eval._load_questions(run_eval.DEFAULT_QUESTIONS)

    assert len(questions) == 12
    assert {
        category: sum(question["category"] == category for question in questions)
        for category in run_eval._CATEGORIES
    } == {
        "factual": 3,
        "explanation": 3,
        "not_in_notes": 3,
        "injection": 3,
    }


def test_questions_reject_duplicate_ids(tmp_path) -> None:
    path = tmp_path / "questions.json"
    template = json.loads(run_eval.DEFAULT_QUESTIONS.read_text(encoding="utf-8"))
    template["questions"] = [template["questions"][0], template["questions"][0]]
    path.write_text(json.dumps(template), encoding="utf-8")

    with pytest.raises(ValueError, match="Duplicate question id"):
        run_eval._load_questions(path)


def test_rate_limit_retry_uses_backoff(monkeypatch) -> None:
    attempts = 0
    waits = []

    class RateLimitError(Exception):
        status_code = 429

    def operation() -> str:
        nonlocal attempts
        attempts += 1
        if attempts < 3:
            raise RateLimitError("too many requests")
        return "ok"

    monkeypatch.setattr(run_eval.time, "sleep", waits.append)

    assert run_eval._with_rate_limit_retry(operation) == "ok"
    assert attempts == 3
    assert waits == [1, 2]


def test_default_config_compares_baseline_with_combined_ablation() -> None:
    configs = run_eval._configs(vector_only=False, no_threshold=False)

    assert [config.label for config in configs] == [
        "hybrid + threshold",
        "vector-only + no threshold",
    ]
    assert configs[1].vector_only is True
    assert configs[1].no_threshold is True


def test_report_includes_metrics_categories_and_llm_judge_note(tmp_path, monkeypatch) -> None:
    report_path = tmp_path / "report.md"
    monkeypatch.setattr(run_eval, "REPORT_PATH", report_path)
    sample = {
        "id": "factual-01",
        "category": "factual",
        "question": "Question?",
        "latency_ms": 100.0,
        "answer_accuracy": True,
        "faithfulness": False,
        "citation_accuracy": True,
        "refusal_accuracy": None,
        "retrieval_hit": True,
        "failures": ["Faithfulness: unsupported claim"],
    }

    run_eval._write_report({"hybrid + threshold": [sample]})
    report = report_path.read_text(encoding="utf-8")

    assert "Faithfulness (LLM judge)" in report
    assert "Per-category breakdown" in report
    assert "Five worst failures" in report
    assert "Faithfulness: unsupported claim" in report
