from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Request
from supabase import Client

from app.auth import AuthenticatedUser, get_current_user
from app.chat import ChatClearRequest, ChatRequest, send_message
from app.db import get_supabase_client
from app.security import limiter

router = APIRouter(prefix="/chat", tags=["chat"])


def _get_chat_user(
    request: Request, user: AuthenticatedUser = Depends(get_current_user)
) -> AuthenticatedUser:
    request.state.authenticated_user_id = str(user.user_id)
    return user


@router.post("")
@limiter.limit("20/minute")
def post_chat(
    request: Request,
    payload: ChatRequest,
    user: AuthenticatedUser = Depends(_get_chat_user),
    supabase: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    return send_message(user.user_id, payload, supabase)


@router.get("/history")
def get_chat_history(
    subject_id: UUID,
    user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_client),
) -> list[dict[str, Any]]:
    result = (
        supabase.table("chat_messages")
        .select("id,subject_id,role,content,citations,created_at")
        .eq("user_id", str(user.user_id))
        .eq("subject_id", str(subject_id))
        .order("created_at")
        .execute()
    )
    return list(result.data or [])


@router.post("/clear")
def clear_chat_history(
    payload: ChatClearRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_client),
) -> dict[str, bool]:
    (
        supabase.table("chat_messages")
        .delete()
        .eq("user_id", str(user.user_id))
        .eq("subject_id", str(payload.subject_id))
        .execute()
    )
    return {"cleared": True}
