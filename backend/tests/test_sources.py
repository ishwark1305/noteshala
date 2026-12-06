from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.auth import AuthenticatedUser, get_current_user
from app.config import settings
from app.db import get_supabase_client
from app.main import app
from app.routers import sources


class FakeQuery:
    def __init__(self, client, table_name: str):
        self.client = client
        self.table_name = table_name
        self.operation = "select"
        self.filters: dict[str, str] = {}
        self.inserted: dict | None = None
        self.values: dict | None = None

    def select(self, _columns: str):
        return self

    def insert(self, row: dict):
        self.operation = "insert"
        self.inserted = row
        return self

    def delete(self):
        self.operation = "delete"
        return self

    def update(self, values: dict):
        self.operation = "update"
        self.values = values
        return self

    def eq(self, column: str, value: str):
        self.filters[column] = value
        return self

    def execute(self):
        rows = self.client.rows.setdefault(self.table_name, [])
        if self.operation == "insert":
            row = dict(self.inserted or {})
            row.setdefault("id", str(uuid4()))
            row.setdefault("created_at", datetime.now(timezone.utc).isoformat())
            if self.table_name == "sources":
                row.setdefault("error_message", None)
                row.setdefault("page_count", None)
            rows.append(row)
            self.client.events.append(("insert", self.table_name))
            return SimpleNamespace(data=[row])

        matching = [
            row
            for row in rows
            if all(str(row.get(key)) == value for key, value in self.filters.items())
        ]
        if self.operation == "delete":
            for row in matching:
                rows.remove(row)
            self.client.events.append(("delete", self.table_name))
        elif self.operation == "update":
            for row in matching:
                row.update(self.values or {})
        return SimpleNamespace(data=matching)


class FakeStorageBucket:
    def __init__(self, client):
        self.client = client

    def upload(self, path: str, _content: bytes, _options: dict):
        self.client.uploaded_paths.append(path)
        self.client.events.append(("upload", path))
        return {"path": path}

    def remove(self, paths: list[str]):
        self.client.removed_paths.extend(paths)
        self.client.events.append(("remove", paths[0]))
        return [{"name": path} for path in paths]


class FakeStorage:
    def __init__(self, client):
        self.client = client

    def from_(self, _bucket: str):
        return FakeStorageBucket(self.client)


class FakeSupabase:
    def __init__(self):
        self.rows: dict[str, list[dict]] = {}
        self.uploaded_paths: list[str] = []
        self.removed_paths: list[str] = []
        self.events: list[tuple[str, str]] = []
        self.storage = FakeStorage(self)

    def table(self, table_name: str):
        return FakeQuery(self, table_name)


@pytest.fixture
def api(monkeypatch: pytest.MonkeyPatch):
    user_id = uuid4()
    subject_id = uuid4()
    client = FakeSupabase()
    client.rows["subjects"] = [
        {
            "id": str(subject_id),
            "user_id": str(user_id),
            "name": "Algorithms",
            "exam_date": None,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
    ]
    monkeypatch.setattr(settings, "supabase_storage_bucket", "test-bucket")
    monkeypatch.setattr(sources, "ingest_source", lambda _source_id, _user_id: None)
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        user_id=user_id, email="student@example.com"
    )
    app.dependency_overrides[get_supabase_client] = lambda: client

    with TestClient(app) as test_client:
        yield test_client, client, user_id, subject_id

    app.dependency_overrides.clear()


def test_upload_rejects_mismatched_magic_bytes_and_logs_event(api) -> None:
    test_client, supabase, user_id, subject_id = api

    response = test_client.post(
        "/sources/upload",
        data={"subject_id": str(subject_id)},
        files={"file": ("notes.pdf", b"not a PDF", "application/pdf")},
    )

    assert response.status_code == 415
    event = supabase.rows["security_events"][0]
    assert event["user_id"] == str(user_id)
    assert event["event_type"] == "upload_rejected"


def test_valid_upload_stores_file_and_creates_source(api) -> None:
    test_client, supabase, user_id, subject_id = api

    response = test_client.post(
        "/sources/upload",
        data={"subject_id": str(subject_id)},
        files={"file": ("lecture.txt", b"Lecture notes", "text/plain")},
    )

    assert response.status_code == 201
    source = response.json()
    assert source["file_type"] == "txt"
    assert source["status"] == "uploaded"
    assert source["storage_path"].startswith(f"{user_id}/{subject_id}/")
    assert supabase.uploaded_paths == [source["storage_path"]]
    assert supabase.rows["sources"][0]["id"] == source["id"]


def test_source_owned_by_another_user_returns_404(api) -> None:
    test_client, supabase, _user_id, _subject_id = api
    source_id = uuid4()
    supabase.rows["sources"] = [
        {
            "id": str(source_id),
            "user_id": str(uuid4()),
            "subject_id": str(uuid4()),
            "file_name": "private.txt",
            "file_type": "txt",
            "storage_path": "another-user/private.txt",
            "status": "uploaded",
            "error_message": None,
            "page_count": None,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
    ]

    response = test_client.get(f"/sources/{source_id}/status")

    assert response.status_code == 404


def test_delete_removes_storage_object_then_source_row(api) -> None:
    test_client, supabase, user_id, subject_id = api
    source_id = uuid4()
    storage_path = f"{user_id}/{subject_id}/{source_id}_notes.txt"
    supabase.rows["sources"] = [
        {
            "id": str(source_id),
            "user_id": str(user_id),
            "subject_id": str(subject_id),
            "file_name": "notes.txt",
            "file_type": "txt",
            "storage_path": storage_path,
            "status": "uploaded",
            "error_message": None,
            "page_count": None,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
    ]

    response = test_client.delete(f"/sources/{source_id}")

    assert response.status_code == 204
    assert supabase.removed_paths == [storage_path]
    assert supabase.rows["sources"] == []
    assert supabase.events[-2:] == [
        ("remove", storage_path),
        ("delete", "sources"),
    ]


def test_delete_source_marks_dependent_assets_stale(api) -> None:
    test_client, supabase, user_id, subject_id = api
    source_id = uuid4()
    storage_path = f"{user_id}/{subject_id}/{source_id}_notes.txt"
    supabase.rows["sources"] = [{
        "id": str(source_id),
        "user_id": str(user_id),
        "subject_id": str(subject_id),
        "file_name": "notes.txt",
        "file_type": "txt",
        "storage_path": storage_path,
        "status": "ready",
        "error_message": None,
        "page_count": 1,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }]
    supabase.rows["study_assets"] = [
        {"id": str(uuid4()), "user_id": str(user_id), "subject_id": str(subject_id), "source_ids": [str(source_id)], "status": "ready"},
        {"id": str(uuid4()), "user_id": str(user_id), "subject_id": str(subject_id), "source_ids": None, "status": "ready"},
        {"id": str(uuid4()), "user_id": str(user_id), "subject_id": str(subject_id), "source_ids": [str(uuid4())], "status": "ready"},
    ]

    response = test_client.delete(f"/sources/{source_id}")

    assert response.status_code == 204
    assert [asset["status"] for asset in supabase.rows["study_assets"][:2]] == ["stale", "stale"]
    assert supabase.rows["study_assets"][2]["status"] == "ready"
