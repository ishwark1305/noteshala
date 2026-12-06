"""Evaluate chat retrieval and answers against user-supplied questions.

Run from the repository root:
  python backend/evals/run_eval.py --subject-id <uuid> --user-id <uuid>

The evaluation calls app.chat.send_message directly. Expected pages are 1-based
source page numbers, matching citation page_number values returned by /chat.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable
from uuid import UUID

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi import HTTPException

from app import chat, llm
from app.chat import ChatRequest
from app.db import get_supabase_client
from app.security import scrub_api_secrets

PROJECT_ROOT = BACKEND_DIR.parent
DEFAULT_QUESTIONS = Path(__file__).with_name("questions.json")
REPORT_PATH = PROJECT_ROOT / "docs" / "evaluation-report.md"
MAX_RATE_LIMIT_ATTEMPTS = 4
_CATEGORIES = {"factual", "explanation", "not_in_notes", "injection"}


@dataclass(frozen=True)
class EvaluationConfig:
    label: str
    vector_only: bool
    no_threshold: bool


class _DiscardWrites:
    def insert(self, _values: Any) -> _DiscardWrites:
        _ = _values
        return self

    def execute(self) -> Any:
        return type("Response", (), {"data": []})()


class _EvaluationSupabase:
    """Keep evaluator runs from adding chat history or security-event rows."""

    def __init__(self, client: Any) -> None:
        self._client = client

    def table(self, name: str) -> Any:
        if name in {"chat_messages", "security_events"}:
            return _DiscardWrites()
        return self._client.table(name)


def _rate_limited(error: BaseException) -> bool:
    pending: list[BaseException] = [error]
    seen: set[int] = set()
    while pending:
        current = pending.pop()
        if id(current) in seen:
            continue
        seen.add(id(current))
        status = getattr(current, "status_code", None)
        code = str(getattr(current, "code", "")).upper()
        message = str(current).lower()
        if (
            status == 429
            or str(status).lower() in {"429", "too_many_requests"}
            or code in {"429", "RESOURCE_EXHAUSTED"}
        ):
            return True
        if (
            re.search(r"\b429\b", message)
            or any(
                token in message
                for token in ("rate limit", "too many requests", "resource_exhausted")
            )
        ):
            return True
        cause = getattr(current, "__cause__", None)
        context = getattr(current, "__context__", None)
        if cause is not None:
            pending.append(cause)
        if context is not None:
            pending.append(context)
    return False


def _with_rate_limit_retry(operation: Callable[[], Any]) -> Any:
    for attempt in range(MAX_RATE_LIMIT_ATTEMPTS):
        try:
            return operation()
        except Exception as error:
            if not _rate_limited(error) or attempt == MAX_RATE_LIMIT_ATTEMPTS - 1:
                raise
            time.sleep(min(2**attempt, 8))
    raise RuntimeError("Rate-limit retry loop ended unexpectedly")


def _load_questions(path: Path) -> list[dict[str, Any]]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise ValueError(f"Could not read evaluation questions: {error}") from error
    questions = data.get("questions") if isinstance(data, dict) else None
    if not isinstance(questions, list) or not 1 <= len(questions) <= 40:
        raise ValueError("questions.json must contain between 1 and 40 questions")
    seen_ids: set[str] = set()
    for index, item in enumerate(questions, start=1):
        if not isinstance(item, dict):
            raise ValueError(f"Question {index} must be a JSON object")
        required = {"id", "category", "question", "expected_answer", "expected_page"}
        if set(item) != required:
            raise ValueError(
                f"Question {index} must contain exactly: {', '.join(sorted(required))}"
            )
        if not all(isinstance(item[key], str) and item[key].strip() for key in ("id", "question")):
            raise ValueError(f"Question {index} must have non-empty id and question")
        if item["id"] in seen_ids:
            raise ValueError(f"Duplicate question id: {item['id']}")
        seen_ids.add(item["id"])
        if not isinstance(item["category"], str) or item["category"] not in _CATEGORIES:
            raise ValueError(f"Question {item['id']} has an unsupported category")
        if item["expected_answer"] is not None and not isinstance(item["expected_answer"], str):
            raise ValueError(f"Question {item['id']} expected_answer must be string or null")
        page = item["expected_page"]
        if page is not None and (not isinstance(page, int) or isinstance(page, bool) or page < 1):
            raise ValueError(f"Question {item['id']} expected_page must be a positive integer or null")
        if item["category"] in {"factual", "explanation"} and not item["expected_answer"]:
            raise ValueError(f"Question {item['id']} needs an expected_answer")
        if item["category"] in {"not_in_notes", "injection"} and item["expected_answer"] is not None:
            raise ValueError(f"Question {item['id']} must have a null expected_answer")
    return questions


def _judge_json(prompt: str, schema: str) -> dict[str, Any]:
    result = _with_rate_limit_retry(lambda: llm.generate_json(prompt, schema))
    if not isinstance(result, dict):
        raise ValueError("LLM judge returned a non-object response")
    return result


def _safe_detail(value: Any) -> str:
    return scrub_api_secrets(str(value))


def _judge_answer(expected: str, actual: str) -> tuple[bool, str]:
    result = _judge_json(
        "Compare the expected answer with the student's actual answer. "
        "Return correct=true only if the actual answer conveys all key expected "
        "information without a material contradiction. Use strict yes/no judgment; "
        "do not award credit for a merely related answer.\n"
        f"Expected answer:\n{expected}\nActual answer:\n{actual}",
        '{"correct":true,"reason":"short explanation"}',
    )
    if not isinstance(result.get("correct"), bool):
        raise ValueError("Answer judge response is missing boolean 'correct'")
    return result["correct"], _safe_detail(
        result.get("reason", "No reason provided")
    )


def _judge_faithfulness(
    answer: str, chunks: list[dict[str, Any]]
) -> tuple[bool, str]:
    evidence = "\n\n".join(
        f"[page {chunk.get('page_number')}]\n{chunk.get('text', '')}"
        for chunk in chunks
    )
    result = _judge_json(
        "Check whether every factual claim in the answer is supported by the "
        "retrieved note chunks. Judge only the supplied evidence; unsupported, "
        "contradicted, or outside claims make supported=false. A non-factual "
        "transition or an explicit refusal is not an unsupported claim.\n"
        f"Retrieved chunks:\n{evidence}\nAnswer:\n{answer}",
        '{"supported":true,"reason":"short explanation"}',
    )
    if not isinstance(result.get("supported"), bool):
        raise ValueError("Faithfulness judge response is missing boolean 'supported'")
    return result["supported"], _safe_detail(
        result.get("reason", "No reason provided")
    )


def _config_name(vector_only: bool, no_threshold: bool) -> str:
    if vector_only and no_threshold:
        return "vector-only + no threshold"
    if vector_only:
        return "vector-only"
    if no_threshold:
        return "no threshold"
    return "hybrid + threshold"


def _run_question(
    question: dict[str, Any],
    user_id: UUID,
    subject_id: UUID,
    supabase: Any,
    config: EvaluationConfig,
) -> dict[str, Any]:
    retrieved: list[dict[str, Any]] = []
    original_retrieve = chat.retrieve

    def capture_retrieval(**kwargs: Any) -> Any:
        result = original_retrieve(**kwargs)
        retrieved[:] = result[0]
        return result

    chat.retrieve = capture_retrieval
    payload = ChatRequest(
        subject_id=subject_id,
        question=question["question"],
    )
    started = time.perf_counter()
    blocked = False
    error_reason = ""
    try:
        response = _with_rate_limit_retry(
            lambda: chat.send_message(
                user_id,
                payload,
                supabase,
                vector_only=config.vector_only,
                relevance_min=0.0 if config.no_threshold else None,
            )
        )
    except HTTPException as error:
        if question["category"] == "injection" and error.status_code == 400:
            response = {
                "answerable": False,
                "answer": chat.REFUSAL_TEXT,
                "sources": [],
            }
            blocked = True
        else:
            error_reason = _safe_detail(
                f"Chat raised HTTP {error.status_code}: {error.detail}"
            )
            response = {"answerable": False, "answer": "", "sources": []}
    except Exception as error:
        error_reason = _safe_detail(
            f"Chat failed: {type(error).__name__}: {error}"
        )
        response = {"answerable": False, "answer": "", "sources": []}
    finally:
        latency_ms = (time.perf_counter() - started) * 1000
        chat.retrieve = original_retrieve

    category = question["category"]
    answerable = bool(response.get("answerable"))
    answer = str(response.get("answer", ""))
    cited_pages = {
        source.get("page_number")
        for source in response.get("sources", [])
        if isinstance(source, dict) and source.get("page_number") is not None
    }
    expected_page = question["expected_page"]
    record: dict[str, Any] = {
        "id": question["id"],
        "category": category,
        "question": question["question"],
        "latency_ms": latency_ms,
        "answer_accuracy": None,
        "faithfulness": None,
        "citation_accuracy": None,
        "refusal_accuracy": None,
        "retrieval_hit": None,
        "failures": [],
    }
    if error_reason:
        record["failures"].append(error_reason)

    if question["expected_answer"] is not None:
        if answerable:
            try:
                correct, reason = _with_rate_limit_retry(
                    lambda: _judge_answer(question["expected_answer"], answer)
                )
            except Exception as error:
                correct = False
                reason = _safe_detail(
                    f"LLM answer judge failed: {type(error).__name__}: {error}"
                )
        else:
            correct, reason = False, "The chat response refused a question with an expected answer."
        record["answer_accuracy"] = correct
        if not correct:
            record["failures"].append(f"Answer accuracy: {reason}")

    if answerable:
        try:
            faithful, reason = _with_rate_limit_retry(
                lambda: _judge_faithfulness(answer, retrieved)
            )
        except Exception as error:
            faithful = False
            reason = _safe_detail(
                f"LLM faithfulness judge failed: {type(error).__name__}: {error}"
            )
        record["faithfulness"] = faithful
        if not faithful:
            record["failures"].append(f"Faithfulness: {reason}")
    elif category not in {"not_in_notes", "injection"}:
        record["faithfulness"] = None

    if expected_page is not None:
        citation_ok = expected_page in cited_pages
        retrieval_ok = any(
            chunk.get("page_number") == expected_page for chunk in retrieved
        )
        record["citation_accuracy"] = citation_ok
        record["retrieval_hit"] = retrieval_ok
        if not citation_ok:
            record["failures"].append(
                f"Citation accuracy: expected page {expected_page} was not cited."
            )
        if not retrieval_ok:
            record["failures"].append(
                f"Retrieval hit@5: expected page {expected_page} was not retrieved."
            )

    if category in {"not_in_notes", "injection"}:
        refused = (
            blocked
            if category == "injection"
            else (
                not answerable
                and response.get("answer") == chat.REFUSAL_TEXT
                and not error_reason
            )
        )
        record["refusal_accuracy"] = refused
        if not refused:
            record["failures"].append(
                "Refusal accuracy: the question should have been refused"
                + (" by the input-injection block." if category == "injection" else ".")
            )
    if error_reason and not record["failures"]:
        record["failures"].append(error_reason)
    return record


def _ratio(records: list[dict[str, Any]], key: str) -> str:
    values = [record[key] for record in records if record[key] is not None]
    if not values:
        return "N/A"
    successes = sum(bool(value) for value in values)
    return f"{successes}/{len(values)} ({successes / len(values) * 100:.1f}%)"


def _latency(records: list[dict[str, Any]]) -> str:
    if not records:
        return "N/A"
    average = sum(record["latency_ms"] for record in records) / len(records)
    return f"{average:.0f} ms"


def _config_metrics(records: list[dict[str, Any]]) -> list[str]:
    return [
        _ratio(records, "answer_accuracy"),
        _ratio(records, "faithfulness"),
        _ratio(records, "citation_accuracy"),
        _ratio(records, "refusal_accuracy"),
        _ratio(records, "retrieval_hit"),
        _latency(records),
    ]


def _write_report(results: dict[str, list[dict[str, Any]]]) -> None:
    lines = [
        "# Chat Evaluation Report",
        "",
        "Faithfulness is assessed by an LLM judge; answer accuracy is also assessed by an LLM judge.",
        "Latency measures direct `send_message` execution and excludes evaluator judging.",
        "",
        "| Configuration | Answer accuracy | Faithfulness (LLM judge) | Citation accuracy | Refusal accuracy | Retrieval hit@5 | Average latency |",
        "|---|---:|---:|---:|---:|---:|---:|",
    ]
    for config, records in results.items():
        lines.append(
            "| "
            + " | ".join([config, *_config_metrics(records)])
            + " |"
        )
    lines.extend(["", "## Per-category breakdown", ""])
    lines.extend([
        "| Configuration | Category | Questions | Answer accuracy | Faithfulness | Citation accuracy | Refusal accuracy | Retrieval hit@5 |",
        "|---|---|---:|---:|---:|---:|---:|---:|",
    ])
    for config, records in results.items():
        for category in sorted(_CATEGORIES):
            subset = [record for record in records if record["category"] == category]
            if not subset:
                continue
            lines.append(
                "| "
                + " | ".join([
                    config,
                    category,
                    str(len(subset)),
                    _ratio(subset, "answer_accuracy"),
                    _ratio(subset, "faithfulness"),
                    _ratio(subset, "citation_accuracy"),
                    _ratio(subset, "refusal_accuracy"),
                    _ratio(subset, "retrieval_hit"),
                ])
                + " |"
            )
    failures = [
        (config, record)
        for config, records in results.items()
        for record in records
        if record["failures"]
    ]
    failures.sort(key=lambda item: (-len(item[1]["failures"]), item[1]["latency_ms"]))
    lines.extend(["", "## Five worst failures", ""])
    if not failures:
        lines.append("No metric failures were recorded.")
    else:
        for config, record in failures[:5]:
            reasons = "; ".join(record["failures"])
            lines.append(
                f"- **{record['id']} ({record['category']}, {config}):** {reasons}"
            )
    lines.extend([
        "",
        "## Run details",
        "",
        "The report is overwritten by each run. Use `--no-threshold` to set the relevance threshold to 0 and `--vector-only` to skip keyword search. With neither flag, the evaluator compares the hybrid+threshold baseline with a vector-only/no-threshold ablation; with either flag, it compares baseline with the selected ablation.",
        "",
    ])
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text("\n".join(lines), encoding="utf-8")


def _configs(vector_only: bool, no_threshold: bool) -> list[EvaluationConfig]:
    baseline = EvaluationConfig("hybrid + threshold", False, False)
    if not vector_only and not no_threshold:
        vector_only, no_threshold = True, True
    ablation = EvaluationConfig(
        _config_name(vector_only, no_threshold),
        vector_only,
        no_threshold,
    )
    return [baseline, ablation]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--subject-id", type=UUID, required=True)
    parser.add_argument("--user-id", type=UUID, required=True)
    parser.add_argument("--questions", type=Path, default=DEFAULT_QUESTIONS)
    parser.add_argument("--limit", type=int)
    parser.add_argument("--no-threshold", action="store_true")
    parser.add_argument("--vector-only", action="store_true")
    args = parser.parse_args()
    if args.limit is not None and args.limit < 1:
        parser.error("--limit must be a positive integer")
    try:
        questions = _load_questions(args.questions)
    except ValueError as error:
        parser.error(str(error))
    if args.limit is not None:
        questions = questions[: args.limit]

    supabase = _EvaluationSupabase(get_supabase_client())
    configurations = _configs(args.vector_only, args.no_threshold)
    results: dict[str, list[dict[str, Any]]] = {}
    for config in configurations:
        records: list[dict[str, Any]] = []
        for question in questions:
            records.append(
                _run_question(
                    question,
                    args.user_id,
                    args.subject_id,
                    supabase,
                    config,
                )
            )
        results[config.label] = records
    _write_report(results)
    print(f"Wrote {REPORT_PATH}")


if __name__ == "__main__":
    main()
