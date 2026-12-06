from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from supabase import Client

from app.auth import AuthenticatedUser, get_current_user
from app.db import get_supabase_client
from app.schemas import SubjectCreate, SubjectRead

router = APIRouter(prefix="/subjects", tags=["subjects"])


@router.post("", response_model=SubjectRead, status_code=status.HTTP_201_CREATED)
def create_subject(
    payload: SubjectCreate,
    user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_client),
) -> SubjectRead:
    result = (
        supabase.table("subjects")
        .insert(
            {
                "user_id": str(user.user_id),
                "name": payload.name,
                "exam_date": payload.exam_date.isoformat() if payload.exam_date else None,
            }
        )
        .execute()
    )
    return SubjectRead.model_validate(_first_row(result.data, "subject"))


@router.get("", response_model=list[SubjectRead])
def list_subjects(
    user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_client),
) -> list[SubjectRead]:
    result = (
        supabase.table("subjects")
        .select("*")
        .eq("user_id", str(user.user_id))
        .execute()
    )
    return [SubjectRead.model_validate(row) for row in result.data]


@router.get("/{subject_id}", response_model=SubjectRead)
def get_subject(
    subject_id: UUID,
    user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_client),
) -> SubjectRead:
    result = (
        supabase.table("subjects")
        .select("*")
        .eq("id", str(subject_id))
        .eq("user_id", str(user.user_id))
        .execute()
    )
    if not result.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Subject not found",
        )
    return SubjectRead.model_validate(result.data[0])


def _first_row(rows: list[dict[str, Any]], resource: str) -> dict[str, Any]:
    if not rows:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to create or retrieve {resource}",
        )
    return rows[0]
