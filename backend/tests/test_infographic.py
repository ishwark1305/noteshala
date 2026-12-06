from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app import infographic, llm, tools
from app.auth import AuthenticatedUser, get_current_user
from app.config import settings
from app.db import get_supabase_client
from app.infographic import (
    InfographicSpec,
    create_infographic_spec,
)
from app.main import app
from app.prompts import build_infographic_image_prompt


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
        self.storage = FakeStorage()

    def table(self, table_name: str):
        return FakeQuery(self, table_name)


class FakeStorage:
    def __init__(self):
        self.files: dict[str, bytes] = {}

    def from_(self, _bucket: str):
        return self

    def upload(self, path: str, content: bytes, _options: dict) -> None:
        self.files[path] = content

    def create_signed_url(self, path: str, _expires_in: int) -> dict[str, str]:
        return {"signedURL": f"https://example.test/{path}"}


def _point(
    heading: str = "Key concept",
    text: str = "A concise note-backed point.",
    icon: str = "idea",
) -> dict[str, str]:
    return {"heading": heading, "text": text, "icon": icon}


def _spec(
    chunk_id: str,
    *,
    template: str = "key_points",
    extra: dict | None = None,
) -> dict:
    value = {
        "title": "Core Concepts",
        "subtitle": "A concise overview",
        "template": template,
        "key_points": [
            _point(f"Concept {index}", icon=icon)
            for index, icon in enumerate(
                ["book", "formula", "warning", "check"], start=1
            )
        ],
        "formulas": ["E = mc^2"],
        "chunk_ids_used": [chunk_id],
    }
    if extra:
        value.update(extra)
    return value


def test_infographic_spec_enforces_text_limits_and_icon_whitelist() -> None:
    chunk_id = str(uuid4())
    valid = InfographicSpec.model_validate(_spec(chunk_id))
    assert len(valid.key_points) == 4

    invalid_icon = _spec(chunk_id)
    invalid_icon["key_points"][0]["icon"] = "rocket"
    with pytest.raises(ValidationError, match="icon"):
        InfographicSpec.model_validate(invalid_icon)

    too_many_heading_words = _spec(chunk_id)
    too_many_heading_words["key_points"][0]["heading"] = "one two three four five six"
    with pytest.raises(ValidationError, match="five words"):
        InfographicSpec.model_validate(too_many_heading_words)

    too_long_point = _spec(chunk_id)
    too_long_point["key_points"][0]["text"] = "x" * 121
    with pytest.raises(ValidationError, match="120"):
        InfographicSpec.model_validate(too_long_point)

    too_many_title_words = _spec(chunk_id)
    too_many_title_words["title"] = "one two three four five six seven eight nine"
    with pytest.raises(ValidationError, match="eight words"):
        InfographicSpec.model_validate(too_many_title_words)


def test_infographic_spec_requires_fields_for_selected_template() -> None:
    chunk_id = str(uuid4())
    process_spec = _spec(
        chunk_id,
        template="process",
        extra={
            "steps": [
                {"n": 1, "text": "Start"},
                {"n": 2, "text": "Continue"},
                {"n": 3, "text": "Finish"},
            ]
        },
    )
    assert InfographicSpec.model_validate(process_spec).template == "process"

    compare_spec = _spec(
        chunk_id,
        template="compare",
        extra={
            "compare": {
                "left": "A",
                "right": "B",
                "rows": [{"label": "Type", "left": "One", "right": "Two"}],
            }
        },
    )
    assert InfographicSpec.model_validate(compare_spec).template == "compare"

    invalid_process = _spec(
        chunk_id,
        template="process",
        extra={"steps": [{"n": 1, "text": "Only one"}]},
    )
    with pytest.raises(ValidationError, match="three to six steps"):
        InfographicSpec.model_validate(invalid_process)


def test_llm_image_helper_reads_inline_png_part(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    png = b"\x89PNG\r\n\x1a\nimage"
    calls: list[dict] = []

    def generate_content(*, model: str, contents: str, config):
        calls.append(
            {
                "model": model,
                "contents": contents,
                "response_modalities": config.response_modalities,
                "aspect_ratio": config.image_config.aspect_ratio,
                "output_mime_type": config.image_config.output_mime_type,
            }
        )
        return SimpleNamespace(
            parts=[
                SimpleNamespace(text="Image generated.", inline_data=None),
                SimpleNamespace(
                    inline_data=SimpleNamespace(
                        data=png,
                        mime_type="image/png",
                    )
                ),
            ]
        )

    monkeypatch.setattr(settings, "gemini_image_model", "image-model")
    monkeypatch.setattr(
        llm,
        "_client",
        lambda: SimpleNamespace(
            models=SimpleNamespace(generate_content=generate_content)
        ),
    )

    assert llm.generate_image("Draw an infographic") == png
    assert calls == [
        {
            "model": "image-model",
            "contents": "Draw an infographic",
            "response_modalities": ["TEXT", "IMAGE"],
            "aspect_ratio": "3:4",
            "output_mime_type": "image/png",
        }
    ]


def test_image_prompt_maps_all_validated_spec_text() -> None:
    chunk_id = str(uuid4())
    process_spec = InfographicSpec.model_validate(
        _spec(
            chunk_id,
            template="process",
            extra={
                "steps": [
                    {"n": 1, "text": "Initialize the system"},
                    {"n": 2, "text": "Process each record"},
                    {"n": 3, "text": "Return the result"},
                ],
                "exam_tip": "Review the sequence before the exam.",
            },
        )
    )
    compare_spec = InfographicSpec.model_validate(
        _spec(
            chunk_id,
            template="compare",
            extra={
                "compare": {
                    "left": "Synchronous",
                    "right": "Asynchronous",
                    "rows": [
                        {
                            "label": "Control",
                            "left": "Clocked",
                            "right": "Event-driven",
                        }
                    ],
                },
                "exam_tip": "Compare the control flow.",
            },
        )
    )

    for spec in (process_spec, compare_spec):
        prompt = build_infographic_image_prompt(
            spec.model_dump(exclude_none=True)
        )
        expected_text = [
            spec.title,
            spec.subtitle,
            *[point.heading for point in spec.key_points],
            *[point.text for point in spec.key_points],
            *spec.formulas,
            spec.exam_tip or "",
        ]
        if spec.steps:
            expected_text.extend(step.text for step in spec.steps)
        if spec.compare:
            expected_text.extend([spec.compare.left, spec.compare.right])
            for row in spec.compare.rows:
                expected_text.extend([row.label, row.left, row.right])

        assert all(text in prompt for text in expected_text)
        assert chunk_id not in prompt
        assert "#0F766E" in prompt
        assert "#15803D" in prompt
        assert "Render the title exactly" in prompt
        assert "Do not paraphrase" in prompt


def test_infographic_validation_drops_unknown_chunk_ids(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    valid_id = str(uuid4())
    unknown_id = str(uuid4())
    generated = _spec(valid_id)
    generated["chunk_ids_used"] = [unknown_id, valid_id, valid_id]
    monkeypatch.setattr(
        infographic.llm,
        "generate_json",
        lambda _prompt, _schema: generated,
    )

    spec, chunk_ids = create_infographic_spec(
        [{"id": valid_id, "text": "The formula E = mc^2 is in these notes."}]
    )

    assert spec.chunk_ids_used == [valid_id]
    assert chunk_ids == [valid_id]


def test_infographic_rejects_formula_not_copied_exactly(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    chunk_id = str(uuid4())
    generated = _spec(chunk_id)
    generated["formulas"] = ["E=mc2"]
    monkeypatch.setattr(
        infographic.llm,
        "generate_json",
        lambda _prompt, _schema: generated,
    )

    with pytest.raises(ValueError, match="formulas must match"):
        create_infographic_spec(
            [{"id": chunk_id, "text": "The formula E = mc^2 is in these notes."}]
        )


def test_infographic_endpoint_stores_spec_and_builds_citations(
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
                }
            ],
            "chunks": [
                {
                    "id": str(chunk_id),
                    "user_id": str(user_id),
                    "source_id": str(source_id),
                    "page_number": 3,
                    "topic_id": None,
                }
            ],
            "study_assets": [],
        }
    )
    monkeypatch.setattr(infographic, "get_supabase_client", lambda: supabase)
    monkeypatch.setattr(tools, "get_supabase_client", lambda: supabase)
    monkeypatch.setattr(
        infographic,
        "gather_notes",
        lambda *_args, **_kwargs: [
            {
                "id": str(chunk_id),
                "text": "The formula E = mc^2 is in these notes.",
            }
        ],
    )
    monkeypatch.setattr(
        infographic.llm,
        "generate_json",
        lambda _prompt, _schema: _spec(str(chunk_id)),
    )
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        user_id=user_id,
        email="student@example.com",
    )
    app.dependency_overrides[get_supabase_client] = lambda: supabase
    try:
        with TestClient(app) as client:
            created = client.post(
                "/tools/infographic",
                json={"subject_id": str(subject_id)},
            )
            asset_id = created.json()["id"]
            detail = client.get(f"/tools/assets/{asset_id}")
    finally:
        app.dependency_overrides.clear()

    asset = supabase.rows["study_assets"][0]
    assert created.status_code == 202
    assert asset["kind"] == "infographic_card"
    assert asset["status"] == "ready"
    assert asset["storage_path"] is None
    assert asset["content"]["title"] == "Core Concepts"
    assert asset["chunk_ids"] == [str(chunk_id)]
    assert detail.json()["citations"] == [
        {
            "chunk_id": str(chunk_id),
            "source_id": str(source_id),
            "file_name": "notes.pdf",
            "page": 3,
            "topic": None,
        }
    ]


def test_ai_infographic_image_is_disabled_by_default(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    user_id = uuid4()
    supabase = FakeSupabase({"study_assets": []})
    monkeypatch.setattr(settings, "enable_ai_image", False)
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        user_id=user_id,
        email="student@example.com",
    )
    app.dependency_overrides[get_supabase_client] = lambda: supabase
    try:
        with TestClient(app) as client:
            response = client.post(
                "/tools/infographic-image",
                json={"asset_id": str(uuid4())},
            )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 404
    assert response.json()["detail"] == "AI infographic images are disabled"


def test_ai_infographic_image_uploads_for_owned_ready_card(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    user_id = uuid4()
    subject_id = uuid4()
    chunk_id = uuid4()
    infographic_id = uuid4()
    spec = _spec(str(chunk_id))
    supabase = FakeSupabase(
        {
            "study_assets": [
                {
                    "id": str(infographic_id),
                    "user_id": str(user_id),
                    "subject_id": str(subject_id),
                    "kind": "infographic_card",
                    "title": "Core Concepts",
                    "status": "ready",
                    "content": spec,
                    "chunk_ids": [str(chunk_id)],
                    "source_ids": [],
                    "topic_id": None,
                    "storage_path": None,
                }
            ]
        }
    )
    monkeypatch.setattr(settings, "enable_ai_image", True)
    monkeypatch.setattr(settings, "gemini_image_model", "image-model")
    monkeypatch.setattr(settings, "gemini_api_key", "test-key")
    monkeypatch.setattr(settings, "supabase_storage_bucket", "study-assets")
    monkeypatch.setattr(
        infographic.llm,
        "generate_image",
        lambda _prompt: b"\x89PNG\r\n\x1a\nimage",
    )
    monkeypatch.setattr(infographic, "get_supabase_client", lambda: supabase)
    monkeypatch.setattr(tools, "get_supabase_client", lambda: supabase)
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        user_id=user_id,
        email="student@example.com",
    )
    app.dependency_overrides[get_supabase_client] = lambda: supabase
    try:
        with TestClient(app) as client:
            unowned = client.post(
                "/tools/infographic-image",
                json={"asset_id": str(uuid4())},
            )
            response = client.post(
                "/tools/infographic-image",
                json={"asset_id": str(infographic_id)},
            )
            image_id = response.json()["id"]
            detail = client.get(f"/tools/assets/{image_id}")
    finally:
        app.dependency_overrides.clear()

    image_asset = next(
        asset
        for asset in supabase.rows["study_assets"]
        if asset["id"] == image_id
    )
    assert unowned.status_code == 404
    assert response.status_code == 202
    assert response.json()["ai_generated"] is True
    assert image_asset["kind"] == "infographic_image"
    assert image_asset["status"] == "ready"
    assert image_asset["content"] == spec
    assert image_asset["storage_path"] == f"{user_id}/{subject_id}/{image_id}.png"
    assert supabase.storage.files[image_asset["storage_path"]].startswith(
        b"\x89PNG\r\n\x1a\n"
    )
    assert detail.json()["signed_url"] == (
        f"https://example.test/{image_asset['storage_path']}"
    )
    assert detail.json()["ai_image_enabled"] is False
    assert detail.json()["ai_generated"] is True


def test_ai_infographic_image_limit_is_three_per_user(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    user_a, user_b = uuid4(), uuid4()
    subject_id = uuid4()
    chunk_id = uuid4()
    card_ids = {user_a: uuid4(), user_b: uuid4()}
    spec = _spec(str(chunk_id))
    supabase = FakeSupabase(
        {
            "study_assets": [
                {
                    "id": str(card_id),
                    "user_id": str(user_id),
                    "subject_id": str(subject_id),
                    "kind": "infographic_card",
                    "title": "Core Concepts",
                    "status": "ready",
                    "content": spec,
                    "chunk_ids": [str(chunk_id)],
                    "source_ids": [],
                    "topic_id": None,
                    "storage_path": None,
                }
                for user_id, card_id in card_ids.items()
            ]
        }
    )
    monkeypatch.setattr(settings, "enable_ai_image", True)
    monkeypatch.setattr(settings, "gemini_image_model", "image-model")
    monkeypatch.setattr(settings, "gemini_api_key", "test-key")
    monkeypatch.setattr(settings, "supabase_storage_bucket", "study-assets")
    monkeypatch.setattr(
        infographic.llm,
        "generate_image",
        lambda _prompt, aspect_ratio="3:4": b"\x89PNG\r\n\x1a\nimage",
    )
    monkeypatch.setattr(infographic, "get_supabase_client", lambda: supabase)
    monkeypatch.setattr(tools, "get_supabase_client", lambda: supabase)
    current_user = [user_a]
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        user_id=current_user[0],
        email="student@example.com",
    )
    app.dependency_overrides[get_supabase_client] = lambda: supabase
    try:
        with TestClient(app) as client:
            responses = []
            for user_id in (user_a, user_a, user_a, user_b, user_b, user_b, user_a):
                current_user[0] = user_id
                responses.append(
                    client.post(
                        "/tools/infographic-image",
                        json={"asset_id": str(card_ids[user_id])},
                    )
                )
    finally:
        app.dependency_overrides.clear()

    assert [response.status_code for response in responses] == [
        202,
        202,
        202,
        202,
        202,
        202,
        429,
    ]
