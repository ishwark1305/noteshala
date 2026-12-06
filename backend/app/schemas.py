from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class SubjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    exam_date: date | None = None


class SubjectRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    name: str
    exam_date: date | None
    created_at: datetime


class SourceRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    subject_id: UUID
    file_name: str
    file_type: Literal["pdf", "txt", "md", "image", "paste"]
    storage_path: str | None
    status: Literal["uploaded", "processing", "ready", "failed"]
    error_message: str | None
    page_count: int | None
    created_at: datetime


class SourcePaste(BaseModel):
    subject_id: UUID
    title: str = Field(min_length=1, max_length=255)
    text: str = Field(min_length=1, max_length=200_000)
