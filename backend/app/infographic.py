from __future__ import annotations

from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

from app import llm
from app.config import settings
from app.db import get_supabase_client
from app.prompts import build_infographic_image_prompt, build_infographic_prompt
from app.tools import NotEnoughNotes, gather_notes, run_asset_job, validate_chunk_ids

InfographicTemplate = Literal["key_points", "process", "compare"]
InfographicIcon = Literal[
    "book",
    "formula",
    "warning",
    "idea",
    "check",
    "link",
    "clock",
    "star",
]


class InfographicRequest(BaseModel):
    subject_id: UUID
    topic_id: UUID | None = None
    source_ids: list[UUID] | None = None
    template: InfographicTemplate | None = None


class InfographicImageRequest(BaseModel):
    asset_id: UUID


class InfographicKeyPoint(BaseModel):
    heading: str = Field(min_length=1)
    text: str = Field(min_length=1, max_length=120)
    icon: InfographicIcon

    @field_validator("heading")
    @classmethod
    def validate_heading(cls, value: str) -> str:
        value = value.strip()
        if not value or len(value.split()) > 5:
            raise ValueError("Infographic headings must contain one to five words")
        return value

    @field_validator("text")
    @classmethod
    def validate_text(cls, value: str) -> str:
        value = value.strip()
        if not value or "\n" in value or "\r" in value:
            raise ValueError("Infographic point text must be a non-empty single line")
        if len(value) > 120:
            raise ValueError("Infographic point text must be at most 120 characters")
        return value


class InfographicStep(BaseModel):
    n: int = Field(ge=1)
    text: str = Field(min_length=1)

    @field_validator("text")
    @classmethod
    def validate_text(cls, value: str) -> str:
        value = value.strip()
        if not value or "\n" in value or "\r" in value:
            raise ValueError("Infographic step text must be a non-empty single line")
        return value


class InfographicCompareRow(BaseModel):
    label: str = Field(min_length=1)
    left: str = Field(min_length=1)
    right: str = Field(min_length=1)


class InfographicCompare(BaseModel):
    left: str = Field(min_length=1)
    right: str = Field(min_length=1)
    rows: list[InfographicCompareRow] = Field(min_length=1)


class InfographicSpec(BaseModel):
    title: str = Field(min_length=1)
    subtitle: str = Field(min_length=1)
    template: InfographicTemplate
    key_points: list[InfographicKeyPoint] = Field(min_length=4, max_length=6)
    formulas: list[str] = Field(default_factory=list, max_length=3)
    steps: list[InfographicStep] | None = None
    compare: InfographicCompare | None = None
    exam_tip: str | None = Field(default=None, max_length=140)
    chunk_ids_used: list[str] = Field(min_length=1)

    @field_validator("steps", mode="before")
    @classmethod
    def normalize_empty_steps(cls, value: Any) -> Any:
        return None if value == [] else value

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        value = value.strip()
        if not value or "\n" in value or "\r" in value:
            raise ValueError("Infographic title must be a non-empty single line")
        if len(value.split()) > 8:
            raise ValueError("Infographic titles must contain one to eight words")
        return value

    @field_validator("subtitle")
    @classmethod
    def validate_subtitle(cls, value: str) -> str:
        value = value.strip()
        if not value or "\n" in value or "\r" in value:
            raise ValueError("Infographic subtitle must be a non-empty single line")
        return value

    @field_validator("exam_tip")
    @classmethod
    def validate_exam_tip(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not value or "\n" in value or "\r" in value:
            raise ValueError("Exam tip must be a non-empty single line")
        if len(value) > 140:
            raise ValueError("Exam tip must be at most 140 characters")
        return value

    @model_validator(mode="after")
    def validate_template_fields(self) -> InfographicSpec:
        if self.template == "process":
            if self.steps is None or not 3 <= len(self.steps) <= 6:
                raise ValueError("Process infographics require three to six steps")
            if self.compare is not None:
                raise ValueError("Process infographics must not include compare data")
            if [step.n for step in self.steps] != list(
                range(1, len(self.steps) + 1)
            ):
                raise ValueError("Process step numbers must be sequential from one")
        elif self.template == "compare":
            if self.compare is None:
                raise ValueError("Compare infographics require compare data")
            if self.steps is not None:
                raise ValueError("Compare infographics must not include process steps")
        elif self.steps is not None or self.compare is not None:
            raise ValueError(
                "Key-points infographics must not include process or compare data"
            )
        return self


def create_infographic_spec(
    chunks: list[dict[str, Any]],
    *,
    template: InfographicTemplate | None = None,
) -> tuple[InfographicSpec, list[str]]:
    prompt = build_infographic_prompt(chunks, template=template)
    schema_hint = (
        '{"title":"string, <= 8 words","subtitle":"string",'
        '"template":"key_points|process|compare","key_points":'
        '[{"heading":"<= 5 words","text":"<= 120 chars","icon":'
        '"book|formula|warning|idea|check|link|clock|star"}],'
        '"formulas":["exact note formula"],"steps":[{"n":1,"text":"string"}],'
        '"compare":{"left":"string","right":"string","rows":'
        '[{"label":"string","left":"string","right":"string"}]},'
        '"exam_tip":"<= 140 chars","chunk_ids_used":["string"]}'
    )
    spec = InfographicSpec.model_validate(llm.generate_json(prompt, schema_hint))
    if template is not None and spec.template != template:
        raise ValueError("Generated infographic does not match the requested template")

    note_text = "\n".join(str(chunk["text"]) for chunk in chunks)
    if any(formula not in note_text for formula in spec.formulas):
        raise ValueError("Infographic formulas must match the notes exactly")

    valid_ids = validate_chunk_ids(spec.chunk_ids_used, chunks)
    if not valid_ids:
        raise NotEnoughNotes()
    validated_spec = spec.model_copy(update={"chunk_ids_used": valid_ids})
    return validated_spec, valid_ids


def generate_infographic_asset(
    asset_id: UUID,
    user_id: UUID,
    request: InfographicRequest,
) -> None:
    supabase = get_supabase_client()
    chunks = gather_notes(
        user_id,
        request.subject_id,
        topic_id=request.topic_id,
        source_ids=request.source_ids,
    )
    spec, chunk_ids = create_infographic_spec(chunks, template=request.template)
    (
        supabase.table("study_assets")
        .update(
            {
                "title": spec.title,
                "content": spec.model_dump(exclude_none=True),
                "chunk_ids": chunk_ids,
            }
        )
        .eq("id", str(asset_id))
        .eq("user_id", str(user_id))
        .execute()
    )


def run_infographic_job(
    asset_id: UUID,
    user_id: UUID,
    request: InfographicRequest,
) -> None:
    run_asset_job(
        asset_id,
        lambda: generate_infographic_asset(asset_id, user_id, request),
        user_id=user_id,
    )


def generate_infographic_image_asset(
    asset_id: UUID,
    user_id: UUID,
    source_asset_id: UUID,
) -> None:
    supabase = get_supabase_client()
    result = (
        supabase.table("study_assets")
        .select("*")
        .eq("id", str(source_asset_id))
        .eq("user_id", str(user_id))
        .execute()
    )
    if not result.data:
        raise ValueError("Infographic not found")
    source_asset = result.data[0]
    if (
        source_asset.get("kind") != "infographic_card"
        or source_asset.get("status") != "ready"
    ):
        raise ValueError("A ready infographic card is required")
    spec = InfographicSpec.model_validate(source_asset.get("content"))
    image_bytes = llm.generate_image(
        build_infographic_image_prompt(spec.model_dump(exclude_none=True))
    )
    storage_path = (
        f"{user_id}/{source_asset['subject_id']}/{asset_id}.png"
    )
    if not settings.supabase_storage_bucket:
        raise RuntimeError("SUPABASE_STORAGE_BUCKET must be configured")
    supabase.storage.from_(settings.supabase_storage_bucket).upload(
        storage_path,
        image_bytes,
        {"content-type": "image/png", "upsert": "false"},
    )
    (
        supabase.table("study_assets")
        .update({"storage_path": storage_path})
        .eq("id", str(asset_id))
        .eq("user_id", str(user_id))
        .execute()
    )


def run_infographic_image_job(
    asset_id: UUID,
    user_id: UUID,
    source_asset_id: UUID,
) -> None:
    run_asset_job(
        asset_id,
        lambda: generate_infographic_image_asset(
            asset_id,
            user_id,
            source_asset_id,
        ),
        user_id=user_id,
    )
