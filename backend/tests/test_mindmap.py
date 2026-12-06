from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app import mindmap, tools
from app.auth import AuthenticatedUser, get_current_user
from app.db import get_supabase_client
from app.main import app
from app.mindmap import MindMapRequest, MindMapTree
from app.tools import NotEnoughNotes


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

    def insert(self, values: dict):
        self.operation = "insert"
        self.values = values
        return self

    def update(self, values: dict):
        self.operation = "update"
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

    def table(self, table_name: str):
        return FakeQuery(self, table_name)


def _node(label: str, chunk_id: str, children: list[dict] | None = None) -> dict:
    return {
        "label": label,
        "note": f"Summary of {label}.",
        "chunk_ids": [chunk_id],
        "children": children or [],
    }


def test_mindmap_model_enforces_depth_and_total_node_limits() -> None:
    chunk_id = str(uuid4())
    too_deep = _node(
        "Level one",
        chunk_id,
        [
            _node(
                "Level two",
                chunk_id,
                [_node("Level three", chunk_id, [_node("Level four", chunk_id)])],
            )
        ],
    )
    with pytest.raises(ValidationError, match="depth"):
        MindMapTree(title="Deep map", children=[too_deep])

    too_many = [_node(f"Node {index}", chunk_id) for index in range(40)]
    with pytest.raises(ValidationError, match="40 nodes"):
        MindMapTree(title="Large map", children=too_many)


def test_mindmap_validation_assigns_stable_ids_and_drops_unknown_chunk_ids(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    valid_id = str(uuid4())
    unknown_id = str(uuid4())
    chunks = [{"id": valid_id, "text": "Known note"}]
    monkeypatch.setattr(
        mindmap.llm,
        "generate_json",
        lambda _prompt, _schema: {
            "title": "Main concepts",
            "children": [
                {
                    **_node(
                        "Core idea",
                        valid_id,
                        [_node("Supporting detail", valid_id)],
                    ),
                    "chunk_ids": [unknown_id, valid_id, valid_id],
                },
                _node("Unsupported idea", unknown_id),
            ],
        },
    )

    tree, chunk_ids = mindmap.create_mindmap(chunks)

    assert [node.id for node in tree.children] == ["n1"]
    assert tree.children[0].children[0].id == "n1.1"
    assert tree.children[0].chunk_ids == [valid_id]
    assert chunk_ids == [valid_id]


def test_mindmap_respects_request_node_limit(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    chunk_id = str(uuid4())
    monkeypatch.setattr(
        mindmap.llm,
        "generate_json",
        lambda _prompt, _schema: {
            "title": "Map",
            "children": [_node("First", chunk_id), _node("Second", chunk_id)],
        },
    )

    with pytest.raises(ValueError, match="2 node limit"):
        mindmap.create_mindmap([{"id": chunk_id, "text": "Notes"}], max_nodes=2)


def test_unknown_topic_raises_not_enough_notes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(mindmap, "get_supabase_client", lambda: object())

    def no_notes(*_args, **_kwargs):
        raise NotEnoughNotes()

    monkeypatch.setattr(mindmap, "gather_notes", no_notes)

    with pytest.raises(NotEnoughNotes, match="Not enough notes on this topic"):
        mindmap.generate_mindmap_asset(
            uuid4(),
            uuid4(),
            MindMapRequest(
                subject_id=uuid4(),
                topic_id=uuid4(),
            ),
        )


def test_mindmap_endpoint_returns_per_node_citations_and_outline(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    user_id = uuid4()
    subject_id = uuid4()
    source_id = uuid4()
    chunk_id = uuid4()
    supabase = FakeSupabase(
        {
            "subjects": [{"id": str(subject_id), "user_id": str(user_id)}],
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
                    "source_id": str(source_id),
                    "page_number": 2,
                    "topic_id": None,
                },
            ],
            "topics": [],
            "study_assets": [],
        }
    )
    monkeypatch.setattr(mindmap, "get_supabase_client", lambda: supabase)
    monkeypatch.setattr(tools, "get_supabase_client", lambda: supabase)
    monkeypatch.setattr(
        mindmap,
        "gather_notes",
        lambda *_args, **_kwargs: [
            {"id": str(chunk_id), "text": "Notes explain the central concept."}
        ],
    )
    monkeypatch.setattr(
        mindmap.llm,
        "generate_json",
        lambda _prompt, _schema: {
            "title": "Central concept",
            "children": [_node("Main idea", str(chunk_id))],
        },
    )
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        user_id=user_id,
        email="student@example.com",
    )
    app.dependency_overrides[get_supabase_client] = lambda: supabase
    try:
        with TestClient(app) as client:
            created = client.post(
                "/tools/mindmap",
                json={"subject_id": str(subject_id)},
            )
            asset_id = created.json()["id"]
            detail = client.get(f"/tools/assets/{asset_id}")
            outline = client.get(f"/tools/mindmap/{asset_id}/outline")
    finally:
        app.dependency_overrides.clear()

    assert created.status_code == 202
    node = detail.json()["content"]["children"][0]
    assert node["id"] == "n1"
    assert node["citations"] == [
        {
            "chunk_id": str(chunk_id),
            "source_id": str(source_id),
            "file_name": "notes.pdf",
            "page": 2,
            "topic": None,
        }
    ]
    assert outline.status_code == 200
    assert outline.text == "# Central concept\n- **Main idea**: Summary of Main idea."

