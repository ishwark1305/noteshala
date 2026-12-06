from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from supabase import Client

from app.auth import AuthenticatedUser, get_current_user
from app.db import get_supabase_client
from app.planner import (
    PlanCreateRequest,
    PlanTaskUpdate,
    build_revision_plan,
    mark_task_done,
)
from app.progress import get_topic_progress

router = APIRouter(prefix="/plan", tags=["plan"])


@router.post("/create", status_code=status.HTTP_201_CREATED)
def create_plan(
    payload: PlanCreateRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    subject = (
        supabase.table("subjects")
        .select("id")
        .eq("id", str(payload.subject_id))
        .eq("user_id", str(user.user_id))
        .execute()
    )
    if not subject.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Subject not found",
        )

    topics = get_topic_progress(user.user_id, supabase, payload.subject_id)
    if not topics:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No topics are available to create a revision plan",
        )
    plan_json = build_revision_plan(
        topics,
        payload.exam_date,
        payload.daily_minutes,
    )
    result = (
        supabase.table("revision_plans")
        .insert(
            {
                "user_id": str(user.user_id),
                "subject_id": str(payload.subject_id),
                "exam_date": payload.exam_date.isoformat(),
                "daily_minutes": payload.daily_minutes,
                "plan_json": plan_json,
            }
        )
        .select("*")
        .execute()
    )
    if not result.data:
        raise RuntimeError("Could not create the revision plan")
    return result.data[0]


@router.get("")
def get_plan(
    subject_id: UUID,
    user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    result = (
        supabase.table("revision_plans")
        .select("*")
        .eq("user_id", str(user.user_id))
        .eq("subject_id", str(subject_id))
        .order("created_at", desc=True)
        .limit(1)
        .execute()
    )
    if not result.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Revision plan not found",
        )
    return result.data[0]


@router.patch("/{plan_id}/task")
def update_plan_task(
    plan_id: UUID,
    payload: PlanTaskUpdate,
    user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    result = (
        supabase.table("revision_plans")
        .select("*")
        .eq("id", str(plan_id))
        .eq("user_id", str(user.user_id))
        .execute()
    )
    if not result.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Revision plan not found",
        )
    plan = result.data[0]
    try:
        updated_plan_json = mark_task_done(
            plan.get("plan_json") or [],
            payload.task_id,
            payload.done,
        )
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Plan task not found",
        ) from error

    update_result = (
        supabase.table("revision_plans")
        .update({"plan_json": updated_plan_json})
        .eq("id", str(plan_id))
        .eq("user_id", str(user.user_id))
        .select("*")
        .execute()
    )
    if not update_result.data:
        raise RuntimeError("Could not update the revision plan")
    return update_result.data[0]
