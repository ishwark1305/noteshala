from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app import audio, tools
from app.audio import AudioRequest
from app.auth import AuthenticatedUser, get_current_user
from app.config import settings
from app.db import get_supabase_client
from app.main import app
from app.tools import NotEnoughNotes


class FakeQuery:
    def __init__(self, client, table_name: str):
        self.client = client
        self.table_name = table_name
        self.filters: dict[str, str] = {}
        self.values: dict | None = None
        self.operation = "select"
        self.ids: list[str] | None = None
        self.id_column = "id"

    def select(self, _columns: str):
        return self

    def insert(self, values: dict):
        self.operation = "insert"
        self.values = values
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

    def execute(self):
        rows = self.client.rows.setdefault(self.table_name, [])
        if self.operation == "insert":
            inserted = dict(self.values or {})
            rows.append(inserted)
            return SimpleNamespace(data=[inserted])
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
        return SimpleNamespace(data=matches)


class FakeSupabase:
    def __init__(self, rows: dict[str, list[dict]]):
        self.rows = rows
        self.storage = FakeStorage(self)

    def table(self, table_name: str):
        return FakeQuery(self, table_name)


class FakeStorage:
    def __init__(self, client):
        self.client = client
        self.files: dict[str, bytes] = {}
        self.downloaded: list[str] = []
        self.uploaded: list[str] = []

    def from_(self, _bucket: str):
        return self

    def download(self, path: str) -> bytes:
        self.downloaded.append(path)
        return self.files[path]

    def upload(self, path: str, content: bytes, _options: dict) -> None:
        self.uploaded.append(path)
        self.files[path] = content


def test_audio_script_validates_and_drops_unknown_chunk_ids(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    chunk_id = str(uuid4())
    chunks = [{"id": chunk_id, "text": "The notes explain the concept."}]
    monkeypatch.setattr(
        audio.llm,
        "generate_json",
        lambda _prompt, _schema: {
            "title": "Concept overview",
            "turns": [{"speaker": "A", "text": "The concept is explained."}],
            "chunk_ids_used": [chunk_id, str(uuid4())],
        },
    )

    script, valid_ids = audio.create_audio_script(
        chunks,
        language_code="en-IN",
        style="narrator",
        length="short",
    )

    assert script.title == "Concept overview"
    assert valid_ids == [chunk_id]


def test_audio_job_marks_asset_failed_when_notes_are_insufficient(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    asset_id = uuid4()
    user_id = uuid4()
    subject_id = uuid4()
    fake_supabase = FakeSupabase(
        {
            "study_assets": [
                {
                    "id": str(asset_id),
                    "user_id": str(user_id),
                    "status": "queued",
                    "error_message": None,
                }
            ]
        }
    )
    monkeypatch.setattr(tools, "get_supabase_client", lambda: fake_supabase)
    monkeypatch.setattr(audio, "get_supabase_client", lambda: fake_supabase)

    def no_notes(*_args, **_kwargs):
        raise NotEnoughNotes()

    monkeypatch.setattr(audio, "gather_notes", no_notes)

    audio.run_audio_job(
        asset_id,
        user_id,
        AudioRequest(subject_id=subject_id, language_code="en-IN"),
    )

    asset = fake_supabase.rows["study_assets"][0]
    assert asset["status"] == "failed"
    assert asset["error_message"] == "Not enough notes on this topic."


def test_audio_script_cost_guard_runs_before_tts(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    asset_id = uuid4()
    user_id = uuid4()
    subject_id = uuid4()
    chunk_id = str(uuid4())
    request = AudioRequest(subject_id=subject_id, language_code="en-IN")
    synthesis_calls = []
    monkeypatch.setattr(audio, "get_supabase_client", lambda: object())
    monkeypatch.setattr(audio, "gather_notes", lambda *_args, **_kwargs: [{"id": chunk_id}])
    monkeypatch.setattr(
        audio,
        "create_audio_script",
        lambda *_args, **_kwargs: (
            audio.AudioScript(
                title="Too long",
                turns=[{"speaker": "A", "text": "12345"}],
                chunk_ids_used=[chunk_id],
            ),
            [chunk_id],
        ),
    )
    monkeypatch.setattr(settings, "max_audio_chars", 4)
    monkeypatch.setattr(
        audio.tts,
        "synthesize_script",
        lambda *_args, **_kwargs: synthesis_calls.append(True) or b"wav",
    )

    with pytest.raises(ValueError, match="character limit"):
        audio.generate_audio_asset(asset_id, user_id, request)

    assert synthesis_calls == []


def test_audio_endpoint_generates_and_reuses_cached_audio(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    user_id = uuid4()
    subject_id = uuid4()
    source_id = uuid4()
    chunk_id = uuid4()
    supabase = FakeSupabase(
        {
            "subjects": [
                {"id": str(subject_id), "user_id": str(user_id)},
            ],
            "sources": [
                {
                    "id": str(source_id),
                    "user_id": str(user_id),
                    "file_name": "notes.pdf",
                },
            ],
            "chunks": [
                {
                    "id": str(chunk_id),
                    "user_id": str(user_id),
                    "subject_id": str(subject_id),
                    "source_id": str(source_id),
                    "topic_id": None,
                    "chunk_index": 0,
                    "page_number": 1,
                    "chunk_text": "The notes explain an important concept. " * 20,
                },
            ],
            "study_assets": [],
        }
    )
    monkeypatch.setattr(settings, "supabase_storage_bucket", "test-bucket")
    monkeypatch.setattr(audio, "get_supabase_client", lambda: supabase)
    monkeypatch.setattr(tools, "get_supabase_client", lambda: supabase)
    monkeypatch.setattr(
        audio.llm,
        "generate_json",
        lambda _prompt, _schema: {
            "title": "Concept overview",
            "turns": [{"speaker": "A", "text": "The concept is important."}],
            "chunk_ids_used": [str(chunk_id)],
        },
    )
    synthesis_calls: list[tuple[list[dict[str, str]], str]] = []
    monkeypatch.setattr(
        audio.tts,
        "synthesize_script",
        lambda turns, language: synthesis_calls.append((turns, language))
        or b"wav-audio",
    )
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        user_id=user_id, email="student@example.com"
    )
    app.dependency_overrides[get_supabase_client] = lambda: supabase
    try:
        with TestClient(app) as client:
            first = client.post(
                "/tools/audio",
                json={"subject_id": str(subject_id), "language_code": "en-IN"},
            )
            second = client.post(
                "/tools/audio",
                json={"subject_id": str(subject_id), "language_code": "en-IN"},
            )
    finally:
        app.dependency_overrides.clear()

    assets = supabase.rows["study_assets"]
    assert first.status_code == 202
    assert second.status_code == 202
    assert len(assets) == 2
    assert all(asset["status"] == "ready" for asset in assets)
    assert assets[0]["storage_path"] == (
        f"{user_id}/{subject_id}/{assets[0]['id']}.wav"
    )
    assert assets[0]["chunk_ids"] == [str(chunk_id)]
    assert assets[0]["content"]["title"] == "Concept overview"
    assert len(synthesis_calls) == 1
    assert supabase.storage.downloaded == [assets[0]["storage_path"]]
    assert supabase.storage.files[assets[1]["storage_path"]] == b"wav-audio"

