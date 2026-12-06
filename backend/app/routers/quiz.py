from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Request
from supabase import Client

from app.auth import AuthenticatedUser, get_current_user
from app.db import get_supabase_client
from app.quiz import (
    QuizGenerateRequest,
    QuizSubmitRequest,
    generate_quiz,
    quiz_results,
    submit_answer,
)
from app.security import limiter

router = APIRouter(prefix="/quiz", tags=["quiz"])


def _get_quiz_user(
    request: Request, user: AuthenticatedUser = Depends(get_current_user)
) -> AuthenticatedUser:
    request.state.authenticated_user_id = str(user.user_id)
    return user


@router.post("/generate")
@limiter.limit("10/hour")
def post_generate_quiz(
    request: Request,
    payload: QuizGenerateRequest,
    user: AuthenticatedUser = Depends(_get_quiz_user),
    supabase: Client = Depends(get_supabase_client),
) -> dict[str, list[dict[str, Any]]]:
    return {
        "questions": generate_quiz(user.user_id, payload, supabase),
    }


@router.post("/submit")
def post_submit_answer(
    payload: QuizSubmitRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    return submit_answer(user.user_id, payload, supabase)


@router.get("/results")
def get_quiz_results(
    subject_id: UUID,
    user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    return quiz_results(user.user_id, subject_id, supabase)
