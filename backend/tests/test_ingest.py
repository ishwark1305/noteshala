from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app import ingest
from app.config import settings
from app.ingest import TextPage, chunk_pages, clean_pages


def test_chunker_limits_size_overlaps_and_preserves_page_number() -> None:
    page = TextPage(page_number=4, text="word " * 410)

    chunks = chunk_pages([page], chunk_size=1000, overlap=150)

    assert len(chunks) > 1
    assert all(len(chunk.chunk_text) <= 1000 for chunk in chunks)
    assert all(chunk.page_number == 4 for chunk in chunks)
    assert [chunk.chunk_index for chunk in chunks] == list(range(len(chunks)))
    assert chunks[0].chunk_text[-150:].strip() == chunks[1].chunk_text[:150].strip()


def test_cleaner_removes_repeated_headers_and_page_numbers_but_keeps_formulas() -> None:
    pages = [
        TextPage(
            page_number=1,
            text="Course Notes\n1\nNewton's law: F = ma\n\nEnergy: E = mc^2",
        ),
        TextPage(
            page_number=2,
            text="Course Notes\n2\nMomentum: p = mv\n\nEquation: a = dv/dt",
        ),
    ]

    cleaned = clean_pages(pages)

    assert "Course Notes" not in cleaned[0].text
    assert "Course Notes" not in cleaned[1].text
    assert cleaned[0].text.startswith("Newton's law: F = ma")
    assert "1" not in cleaned[0].text.splitlines()
    assert "2" not in cleaned[1].text.splitlines()
    assert "E = mc^2" in cleaned[0].text
    assert "a = dv/dt" in cleaned[1].text


class FakeQuery:
    def __init__(self, client, table_name: str):
        self.client = client
        self.table_name = table_name
        self.operation = "select"
        self.filters: dict[str, str] = {}
        self.values: dict | list[dict] | None = None

    def select(self, _columns: str):
        return self

    def eq(self, column: str, value: str):
        self.filters[column] = value
        return self

    def update(self, values: dict):
        self.operation = "update"
        self.values = values
        return self

    def insert(self, values: dict | list[dict]):
        self.operation = "insert"
        self.values = values
        return self

    def execute(self):
        self.client.query_filters.append((self.table_name, dict(self.filters)))
        rows = self.client.rows.setdefault(self.table_name, [])
        matches = [
            row
            for row in rows
            if all(str(row.get(key)) == value for key, value in self.filters.items())
        ]
        if self.operation == "update":
            for row in matches:
                row.update(self.values or {})
            return SimpleNamespace(data=matches)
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
        return SimpleNamespace(data=matches)


class FakeStorageBucket:
    def __init__(self, client):
        self.client = client

    def download(self, _path: str) -> bytes:
        return self.client.file_bytes


class FakeStorage:
    def __init__(self, client):
        self.client = client

    def from_(self, _bucket: str):
        return FakeStorageBucket(self.client)


class FakeSupabase:
    def __init__(self, file_bytes: bytes):
        self.file_bytes = file_bytes
        self.rows: dict[str, list[dict]] = {}
        self.query_filters: list[tuple[str, dict[str, str]]] = []
        self.storage = FakeStorage(self)

    def table(self, table_name: str):
        return FakeQuery(self, table_name)


def test_ingestion_uses_mocked_llm_and_persists_owner_scoped_chunks(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    user_id = uuid4()
    subject_id = uuid4()
    source_id = uuid4()
    supabase = FakeSupabase(
        b"# Calculus\n\nA derivative measures the instantaneous rate of change."
    )
    supabase.rows["sources"] = [
        {
            "id": str(source_id),
            "user_id": str(user_id),
            "subject_id": str(subject_id),
            "file_type": "txt",
            "storage_path": f"{user_id}/{subject_id}/notes.txt",
            "status": "uploaded",
            "error_message": None,
            "page_count": None,
        }
    ]
    monkeypatch.setattr(ingest, "get_supabase_client", lambda: supabase)
    monkeypatch.setattr(settings, "supabase_storage_bucket", "test-bucket")
    monkeypatch.setattr(settings, "embed_dim", 768)

    generate_calls = 0

    def fake_generate_json(_prompt: str, _schema_hint: str) -> dict:
        nonlocal generate_calls
        generate_calls += 1
        if generate_calls == 1:
            return {"topics": ["Calculus", "Algebra", "Geometry", "Statistics", "Logic"]}
        return {
            "assignments": [{"chunk_index": 0, "topic": "Calculus"}],
            "new_topics": [],
        }

    monkeypatch.setattr(ingest, "generate_json", fake_generate_json)
    monkeypatch.setattr(
        ingest,
        "embed_texts",
        lambda texts: [[0.25] * 768 for _ in texts],
    )

    ingest.ingest_source(source_id, user_id)

    assert generate_calls == 2
    assert supabase.rows["sources"][0]["status"] == "ready"
    assert supabase.rows["sources"][0]["page_count"] == 1
    assert len(supabase.rows["topics"]) == 5
    assert len(supabase.rows["chunks"]) == 1
    chunk = supabase.rows["chunks"][0]
    assert chunk["user_id"] == str(user_id)
    assert chunk["subject_id"] == str(subject_id)
    assert chunk["source_id"] == str(source_id)
    assert chunk["page_number"] == 1
    assert len(chunk["embedding"]) == 768
    assert supabase.query_filters[0] == (
        "sources",
        {"id": str(source_id), "user_id": str(user_id)},
    )
    assert all(
        filters.get("user_id") == str(user_id)
        for table, filters in supabase.query_filters
        if filters and not (table == "sources" and filters == {"id": str(source_id)})
    )
