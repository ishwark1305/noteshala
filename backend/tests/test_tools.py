from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.auth import AuthenticatedUser, get_current_user
from app.config import settings
from app.db import get_supabase_client
from app.main import app
from app.tools import NotEnoughNotes, build_citations, gather_notes, validate_chunk_ids
from app import tools


class FakeQuery:
    def __init__(self, client, table_name: str):
        self.client = client
        self.table_name = table_name
        self.operation = "select"
        self.filters: dict[str, str] = {}
        self.ids: list[str] | None = None
        self.id_column = "id"
        self.values: dict | None = None

    def select(self, _columns: str):
        return self

    def eq(self, column: str, value: str):
        self.filters[column] = value
        return self

    def in_(self, column: str, values: list[str]):
        self.ids = values
        self.id_column = column
        return self

    def order(self, _column: str, **_kwargs):
        return self

    def update(self, values: dict):
        self.operation = "update"
        self.values = values
        return self

    def delete(self):
        self.operation = "delete"
        return self

    def execute(self):
        rows = self.client.rows.setdefault(self.table_name, [])
        matches = [
            row
            for row in rows
            if all(str(row.get(key)) == value for key, value in self.filters.items())
            and (
                self.ids is None
                or str(row.get(self.id_column)) in self.ids
            )
        ]
        if self.operation == "update":
            for row in matches:
                row.update(self.values or {})
        elif self.operation == "delete":
            for row in matches:
                rows.remove(row)
        return SimpleNamespace(data=matches)


class FakeStorageBucket:
    def __init__(self, client):
        self.client = client

    def create_signed_url(self, path: str, expires_in: int) -> dict[str, str]:
        self.client.signed_paths.append((path, expires_in))
        return {"signedURL": f"https://storage.example/{path}?token=signed"}

    def remove(self, paths: list[str]) -> list[dict[str, str]]:
        self.client.removed_paths.extend(paths)
        return [{"name": path} for path in paths]


class FakeStorage:
    def __init__(self, client):
        self.client = client

    def from_(self, _bucket: str):
        return FakeStorageBucket(self.client)


class FakeSupabase:
    def __init__(self):
        self.rows: dict[str, list[dict]] = {}
        self.signed_paths: list[tuple[str, int]] = []
        self.removed_paths: list[str] = []
        self.storage = FakeStorage(self)

    def table(self, table_name: str):
        return FakeQuery(self, table_name)


def _note_rows(user_id, source_ids, topic_ids, text_length=1000):
    rows = []
    for index, (source_id, topic_id) in enumerate(
        (source_id, topic_id)
        for source_id in source_ids
        for topic_id in topic_ids
    ):
        rows.append(
            {
                "id": str(uuid4()),
                "user_id": str(user_id),
                "subject_id": str(uuid4()),
                "source_id": str(source_id),
                "topic_id": str(topic_id),
                "chunk_index": index,
                "page_number": index + 1,
                "chunk_text": chr(65 + index) * text_length,
            }
        )
    return rows


def test_gather_notes_caps_evenly_across_source_topic_groups(monkeypatch) -> None:
    user_id = uuid4()
    subject_id = uuid4()
    source_ids = [uuid4(), uuid4()]
    topic_ids = [uuid4(), uuid4()]
    supabase = FakeSupabase()
    supabase.rows["chunks"] = _note_rows(user_id, source_ids, topic_ids)
    for row in supabase.rows["chunks"]:
        row["subject_id"] = str(subject_id)
    supabase.rows["sources"] = [
        {"id": str(source_id), "user_id": str(user_id), "file_name": f"{i}.pdf"}
        for i, source_id in enumerate(source_ids)
    ]
    supabase.rows["topics"] = [
        {
            "id": str(topic_id),
            "user_id": str(user_id),
            "subject_id": str(subject_id),
            "name": f"Topic {i}",
        }
        for i, topic_id in enumerate(topic_ids)
    ]
    monkeypatch.setattr(tools, "get_supabase_client", lambda: supabase)
    monkeypatch.setattr(settings, "min_tool_chars", 600)

    chunks = gather_notes(user_id, subject_id, max_chars=1200)

    assert sum(len(chunk["text"]) for chunk in chunks) == 1200
    assert len(chunks) == 4
    assert {len(chunk["text"]) for chunk in chunks} == {300}
    assert {chunk["source_id"] for chunk in chunks} == {
        str(source_id) for source_id in source_ids
    }
    assert {chunk["topic"] for chunk in chunks} == {"Topic 0", "Topic 1"}


def test_gather_notes_raises_when_available_text_is_too_short(monkeypatch) -> None:
    user_id = uuid4()
    subject_id = uuid4()
    source_id = uuid4()
    topic_id = uuid4()
    supabase = FakeSupabase()
    supabase.rows["chunks"] = _note_rows(
        user_id, [source_id], [topic_id], text_length=500
    )
    for row in supabase.rows["chunks"]:
        row["subject_id"] = str(subject_id)
    supabase.rows["sources"] = [
        {"id": str(source_id), "user_id": str(user_id), "file_name": "notes.pdf"}
    ]
    supabase.rows["topics"] = [
        {"id": str(topic_id), "user_id": str(user_id), "name": "Topic"}
    ]
    monkeypatch.setattr(tools, "get_supabase_client", lambda: supabase)
    monkeypatch.setattr(settings, "min_tool_chars", 600)

    with pytest.raises(NotEnoughNotes, match="Not enough notes on this topic."):
        gather_notes(user_id, subject_id)


def test_chunk_id_validation_drops_unknown_and_duplicate_ids() -> None:
    chunk_id = uuid4()
    gathered = [{"id": str(chunk_id), "text": "note"}]

    valid = validate_chunk_ids(
        [str(uuid4()), str(chunk_id), str(chunk_id)],
        gathered,
    )

    assert valid == [str(chunk_id)]


def test_secret_values_are_redacted_from_asset_job_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "gemini_api_key", "gemini-secret-test")
    monkeypatch.setattr(settings, "sarvam_api_key", "sarvam-secret-test")

    message = tools._short_error(
        RuntimeError(
            "Gemini gemini-secret-test; Sarvam sarvam-secret-test"
        )
    )

    assert "gemini-secret-test" not in message
    assert "sarvam-secret-test" not in message
    assert "[REDACTED API KEY]" in message


def test_asset_routes_are_user_scoped_and_manage_signed_files(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    user_id = uuid4()
    other_user_id = uuid4()
    subject_id = uuid4()
    own_asset_id = uuid4()
    other_asset_id = uuid4()
    supabase = FakeSupabase()
    supabase.rows["study_assets"] = [
        {
            "id": str(own_asset_id),
            "user_id": str(user_id),
            "subject_id": str(subject_id),
            "kind": "audio",
            "title": "Audio",
            "storage_path": "my-audio.wav",
            "created_at": datetime.now(timezone.utc).isoformat(),
        },
        {
            "id": str(other_asset_id),
            "user_id": str(other_user_id),
            "subject_id": str(subject_id),
            "kind": "audio",
            "title": "Private audio",
            "storage_path": "other-audio.wav",
            "created_at": datetime.now(timezone.utc).isoformat(),
        },
    ]
    monkeypatch.setattr(settings, "supabase_storage_bucket", "test-bucket")
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        user_id=user_id, email="student@example.com"
    )
    app.dependency_overrides[get_supabase_client] = lambda: supabase
    try:
        with TestClient(app) as test_client:
            listing = test_client.get(
                "/tools/assets", params={"subject_id": str(subject_id)}
            )
            private_detail = test_client.get(f"/tools/assets/{other_asset_id}")
            detail = test_client.get(f"/tools/assets/{own_asset_id}")
            deleted = test_client.delete(f"/tools/assets/{own_asset_id}")
    finally:
        app.dependency_overrides.clear()

    assert listing.status_code == 200
    assert [row["id"] for row in listing.json()] == [str(own_asset_id)]
    assert private_detail.status_code == 404
    assert detail.status_code == 200
    assert detail.json()["signed_url"].startswith("https://storage.example/")
    assert supabase.signed_paths == [("my-audio.wav", 3600)]
    assert deleted.status_code == 204
    assert supabase.removed_paths == ["my-audio.wav"]
    assert [row["id"] for row in supabase.rows["study_assets"]] == [
        str(other_asset_id)
    ]

