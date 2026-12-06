from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import uuid4

from fastapi.testclient import TestClient

from app.auth import AuthenticatedUser, get_current_user
from app.db import get_supabase_client
from app.main import app
from app import quiz
from app.routers import quiz as quiz_router


class FakeQuery:
    def __init__(self, client, table_name: str):
        self.client = client
        self.table_name = table_name
        self.operation = "select"
        self.filters: dict[str, str] = {}
        self.ids: list[str] | None = None
        self.id_column = "id"
        self.ids: list[str] | None = None
        self.max_rows: int | None = None
        self.values: dict | list[dict] | None = None

    def select(self, _columns: str):
        return self

    def eq(self, column: str, value: str):
        self.filters[column] = value
        return self

    def in_(self, column: str, values: list[str]):
        assert column in {"id", "question_id", "topic_id"}
        self.ids = values
        self.id_column = column
        return self

    def order(self, _column: str, **_kwargs):
        return self

    def limit(self, rows: int):
        self.max_rows = rows
        return self

    def insert(self, values: dict | list[dict]):
        self.operation = "insert"
        self.values = values
        return self

    def execute(self):
        rows = self.client.rows.setdefault(self.table_name, [])
        if self.operation == "insert":
            values = self.values if isinstance(self.values, list) else [self.values or {}]
            inserted = []
            for value in values:
                row = dict(value)
                row.setdefault("id", str(uuid4()))
                row.setdefault("created_at", datetime.now(timezone.utc).isoformat())
                rows.append(row)
                inserted.append(row)
            return SimpleNamespace(data=inserted)

        matches = [
            row
            for row in rows
            if all(str(row.get(key)) == value for key, value in self.filters.items())
            and (
                self.ids is None
                or str(row.get(getattr(self, "id_column", "id"))) in self.ids
            )
        ]
        if self.max_rows is not None:
            matches = matches[: self.max_rows]
        return SimpleNamespace(data=matches)


class FakeSupabase:
    def __init__(self):
        self.rows: dict[str, list[dict]] = {}

    def table(self, table_name: str):
        return FakeQuery(self, table_name)


def test_generate_endpoint_does_not_leak_answers_and_discards_invalid_refs(
    monkeypatch,
) -> None:
    user_id = uuid4()
    subject_id = uuid4()
    topic_id = uuid4()
    chunk_id = uuid4()
    supabase = FakeSupabase()
    supabase.rows["topics"] = [
        {
            "id": str(topic_id),
            "user_id": str(user_id),
            "subject_id": str(subject_id),
            "name": "Normalization",
        }
    ]
    supabase.rows["chunks"] = [
        {
            "id": str(chunk_id),
            "user_id": str(user_id),
            "subject_id": str(subject_id),
            "topic_id": str(topic_id),
            "chunk_index": 0,
            "chunk_text": "3NF removes transitive dependencies.",
        }
    ]
    monkeypatch.setattr(
        quiz,
        "generate_json",
        lambda *_args: {
            "questions": [
                {
                    "question_text": "What does 3NF remove?",
                    "options": [
                        "Transitive dependencies",
                        "Primary keys",
                        "All relations",
                        "Foreign keys",
                    ],
                    "correct_answer": "Transitive dependencies",
                    "explanation": "3NF removes transitive dependencies.",
                    "difficulty": "easy",
                    "chunk_ids_used": [str(chunk_id)],
                },
                {
                    "question_text": "Invalid source reference?",
                    "options": ["A", "B", "C", "D"],
                    "correct_answer": "A",
                    "explanation": "Not grounded.",
                    "difficulty": "easy",
                    "chunk_ids_used": [str(uuid4())],
                },
            ]
        },
    )
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        user_id=user_id, email="student@example.com"
    )
    app.dependency_overrides[get_supabase_client] = lambda: supabase
    try:
        with TestClient(app) as test_client:
            response = test_client.post(
                "/quiz/generate",
                json={"subject_id": str(subject_id), "n": 2},
            )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    body = response.json()
    assert len(body["questions"]) == 1
    question = body["questions"][0]
    assert "correct_answer" not in question
    assert "explanation" not in question
    assert supabase.rows["quiz_questions"][0]["correct_answer"] == (
        "Transitive dependencies"
    )
    assert supabase.rows["quiz_questions"][0]["explanation"]


def test_submit_checks_question_ownership_before_recording_attempt() -> None:
    user_id = uuid4()
    question_id = uuid4()
    supabase = FakeSupabase()
    supabase.rows["quiz_questions"] = [
        {
            "id": str(question_id),
            "user_id": str(uuid4()),
            "correct_answer": "Option A",
            "explanation": "Explanation",
        }
    ]
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        user_id=user_id, email="student@example.com"
    )
    app.dependency_overrides[get_supabase_client] = lambda: supabase
    try:
        with TestClient(app) as test_client:
            response = test_client.post(
                "/quiz/submit",
                json={
                    "question_id": str(question_id),
                    "selected_answer": "Option A",
                    "time_taken_seconds": 12,
                },
            )
            supabase.rows["quiz_questions"][0]["user_id"] = str(user_id)
            owned_response = test_client.post(
                "/quiz/submit",
                json={
                    "question_id": str(question_id),
                    "selected_answer": "Option A",
                    "time_taken_seconds": 12,
                },
            )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 404
    assert owned_response.status_code == 200
    assert owned_response.json()["is_correct"] is True
    assert supabase.rows["quiz_attempts"][0]["user_id"] == str(user_id)


def test_quiz_generation_is_limited_to_ten_requests_per_user(monkeypatch) -> None:
    user_id = uuid4()
    subject_id = uuid4()
    supabase = FakeSupabase()
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        user_id=user_id, email="student@example.com"
    )
    app.dependency_overrides[get_supabase_client] = lambda: supabase
    monkeypatch.setattr(quiz_router, "generate_quiz", lambda *_args: [])
    try:
        with TestClient(app) as test_client:
            responses = [
                test_client.post(
                    "/quiz/generate",
                    json={"subject_id": str(subject_id)},
                )
                for _ in range(11)
            ]
    finally:
        app.dependency_overrides.clear()

    assert all(response.status_code == 200 for response in responses[:10])
    assert responses[10].status_code == 429

