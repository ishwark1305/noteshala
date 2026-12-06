from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends
from supabase import Client

from app.auth import AuthenticatedUser, get_current_user
from app.db import get_supabase_client
from app.progress import get_topic_progress, get_weak_topics

router = APIRouter(prefix="/progress", tags=["progress"])


@router.get("/topics")
def list_topic_progress(
    subject_id: UUID | None = None,
    user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_client),
) -> list[dict[str, Any]]:
    return get_topic_progress(user.user_id, supabase, subject_id)


@router.get("/weak-topics")
def list_weak_topics(
    subject_id: UUID | None = None,
    user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_client),
) -> list[dict[str, Any]]:
    return get_weak_topics(user.user_id, supabase, subject_id)
