from typing import Any, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from fastapi.responses import PlainTextResponse
from supabase import Client

from app.auth import AuthenticatedUser, get_current_user
from app.audio import AudioRequest, run_audio_job
from app.config import settings
from app.db import get_supabase_client
from app.infographic import (
    InfographicImageRequest,
    InfographicRequest,
    InfographicSpec,
    run_infographic_image_job,
    run_infographic_job,
)
from app.mindmap import (
    MindMapRequest,
    add_node_citations,
    format_mindmap_outline,
    run_mindmap_job,
)
from app.security import limiter
from app.tools import NotEnoughNotes, build_citations

router = APIRouter(prefix="/tools", tags=["study tools"])


def _get_tools_user(
    request: Request, user: AuthenticatedUser = Depends(get_current_user)
) -> AuthenticatedUser:
    request.state.authenticated_user_id = str(user.user_id)
    return user


@router.post("/audio", status_code=status.HTTP_202_ACCEPTED)
@limiter.limit("5/hour")
def post_audio(
    request: Request,
    payload: AudioRequest,
    background_tasks: BackgroundTasks,
    user: AuthenticatedUser = Depends(_get_tools_user),
    supabase: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    _require_owned_subject(supabase, payload.subject_id, user.user_id)
    if payload.topic_id is not None:
        topic = (
            supabase.table("topics")
            .select("id")
            .eq("id", str(payload.topic_id))
            .eq("subject_id", str(payload.subject_id))
            .eq("user_id", str(user.user_id))
            .execute()
        )
        if not topic.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Topic not found",
            )

    source_ids = list(dict.fromkeys(payload.source_ids or []))
    if payload.source_ids is not None:
        if not source_ids:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="source_ids must include at least one source",
            )
        sources = (
            supabase.table("sources")
            .select("id")
            .eq("user_id", str(user.user_id))
            .eq("subject_id", str(payload.subject_id))
            .in_("id", [str(source_id) for source_id in source_ids])
            .execute()
        )
        if len(sources.data or []) != len(source_ids):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="One or more sources were not found",
            )

    asset_id = uuid4()
    result = (
        supabase.table("study_assets")
        .insert(
            {
                "id": str(asset_id),
                "user_id": str(user.user_id),
                "subject_id": str(payload.subject_id),
                "kind": "audio",
                "topic_id": str(payload.topic_id) if payload.topic_id else None,
                "source_ids": [str(source_id) for source_id in source_ids]
                if payload.source_ids is not None
                else None,
                "title": "Audio overview",
                "language_code": payload.language_code,
                "status": "queued",
            }
        )
        .select("*")
        .execute()
    )
    if not result.data:
        raise RuntimeError("Could not create the audio asset")
    asset = result.data[0]
    background_tasks.add_task(run_audio_job, asset_id, user.user_id, payload)
    return asset


@router.post("/mindmap", status_code=status.HTTP_202_ACCEPTED)
@limiter.limit("10/hour")
def post_mindmap(
    request: Request,
    payload: MindMapRequest,
    background_tasks: BackgroundTasks,
    user: AuthenticatedUser = Depends(_get_tools_user),
    supabase: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    _require_owned_subject(supabase, payload.subject_id, user.user_id)
    if payload.topic_id is not None:
        topic = (
            supabase.table("topics")
            .select("id")
            .eq("id", str(payload.topic_id))
            .eq("subject_id", str(payload.subject_id))
            .eq("user_id", str(user.user_id))
            .execute()
        )
        if not topic.data:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(NotEnoughNotes()),
            )

    source_ids = list(dict.fromkeys(payload.source_ids or []))
    if payload.source_ids is not None:
        if not source_ids:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="source_ids must include at least one source",
            )
        sources = (
            supabase.table("sources")
            .select("id")
            .eq("user_id", str(user.user_id))
            .eq("subject_id", str(payload.subject_id))
            .in_("id", [str(source_id) for source_id in source_ids])
            .execute()
        )
        if len(sources.data or []) != len(source_ids):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="One or more sources were not found",
            )

    asset_id = uuid4()
    result = (
        supabase.table("study_assets")
        .insert(
            {
                "id": str(asset_id),
                "user_id": str(user.user_id),
                "subject_id": str(payload.subject_id),
                "kind": "mindmap",
                "topic_id": str(payload.topic_id) if payload.topic_id else None,
                "source_ids": [str(source_id) for source_id in source_ids]
                if payload.source_ids is not None
                else None,
                "title": "Mind map",
                "status": "queued",
            }
        )
        .select("*")
        .execute()
    )
    if not result.data:
        raise RuntimeError("Could not create the mind map asset")
    asset = result.data[0]
    background_tasks.add_task(run_mindmap_job, asset_id, user.user_id, payload)
    return asset


@router.post("/infographic", status_code=status.HTTP_202_ACCEPTED)
@limiter.limit("10/hour")
def post_infographic(
    request: Request,
    payload: InfographicRequest,
    background_tasks: BackgroundTasks,
    user: AuthenticatedUser = Depends(_get_tools_user),
    supabase: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    _require_owned_subject(supabase, payload.subject_id, user.user_id)
    if payload.topic_id is not None:
        topic = (
            supabase.table("topics")
            .select("id")
            .eq("id", str(payload.topic_id))
            .eq("subject_id", str(payload.subject_id))
            .eq("user_id", str(user.user_id))
            .execute()
        )
        if not topic.data:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(NotEnoughNotes()),
            )

    source_ids = list(dict.fromkeys(payload.source_ids or []))
    if payload.source_ids is not None:
        if not source_ids:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="source_ids must include at least one source",
            )
        sources = (
            supabase.table("sources")
            .select("id")
            .eq("user_id", str(user.user_id))
            .eq("subject_id", str(payload.subject_id))
            .in_("id", [str(source_id) for source_id in source_ids])
            .execute()
        )
        if len(sources.data or []) != len(source_ids):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="One or more sources were not found",
            )

    asset_id = uuid4()
    result = (
        supabase.table("study_assets")
        .insert(
            {
                "id": str(asset_id),
                "user_id": str(user.user_id),
                "subject_id": str(payload.subject_id),
                "kind": "infographic_card",
                "topic_id": str(payload.topic_id) if payload.topic_id else None,
                "source_ids": [str(source_id) for source_id in source_ids]
                if payload.source_ids is not None
                else None,
                "title": "Infographic",
                "status": "queued",
                "storage_path": None,
            }
        )
        .select("*")
        .execute()
    )
    if not result.data:
        raise RuntimeError("Could not create the infographic asset")
    asset = result.data[0]
    background_tasks.add_task(
        run_infographic_job,
        asset_id,
        user.user_id,
        payload,
    )
    return asset


@router.post("/infographic-image", status_code=status.HTTP_202_ACCEPTED)
@limiter.limit("3/hour")
def post_infographic_image(
    request: Request,
    payload: InfographicImageRequest,
    background_tasks: BackgroundTasks,
    user: AuthenticatedUser = Depends(_get_tools_user),
    supabase: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    if not _ai_image_enabled():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="AI infographic images are disabled",
        )

    source_asset = _get_asset(supabase, payload.asset_id, user.user_id)
    if source_asset.get("kind") != "infographic_card":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Infographic not found",
        )
    if source_asset.get("status") != "ready" or not isinstance(
        source_asset.get("content"), dict
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Infographic is not ready",
        )
    spec = InfographicSpec.model_validate(source_asset["content"])

    asset_id = uuid4()
    result = (
        supabase.table("study_assets")
        .insert(
            {
                "id": str(asset_id),
                "user_id": str(user.user_id),
                "subject_id": str(source_asset["subject_id"]),
                "kind": "infographic_image",
                "topic_id": source_asset.get("topic_id"),
                "source_ids": source_asset.get("source_ids"),
                "title": f"{source_asset['title']} (AI image)",
                "content": spec.model_dump(exclude_none=True),
                "chunk_ids": spec.chunk_ids_used,
                "status": "queued",
                "storage_path": None,
            }
        )
        .select("*")
        .execute()
    )
    if not result.data:
        raise RuntimeError("Could not create the infographic image asset")
    asset = result.data[0]
    background_tasks.add_task(
        run_infographic_image_job,
        asset_id,
        user.user_id,
        payload.asset_id,
    )
    return {**asset, "ai_generated": True}


@router.get("/assets")
def list_assets(
    subject_id: UUID,
    kind: Literal[
        "audio", "mindmap", "infographic_card", "infographic_image"
    ]
    | None = None,
    user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_client),
) -> list[dict[str, Any]]:
    query = (
        supabase.table("study_assets")
        .select("*")
        .eq("user_id", str(user.user_id))
        .eq("subject_id", str(subject_id))
    )
    if kind is not None:
        query = query.eq("kind", kind)
    result = query.order("created_at", desc=True).execute()
    return list(result.data or [])


@router.get("/assets/{asset_id}")
def get_asset(
    asset_id: UUID,
    user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    asset = _get_asset(supabase, asset_id, user.user_id)
    if asset.get("kind") == "mindmap" and isinstance(asset.get("content"), dict):
        asset = {
            **asset,
            "content": add_node_citations(
                asset["content"],
                user.user_id,
                supabase,
            ),
        }
    elif asset.get("kind") == "infographic_card":
        asset = {
            **asset,
            "citations": build_citations(
                user.user_id,
                asset.get("chunk_ids") or [],
                supabase,
            ),
        }
    signed_url = None
    if asset.get("storage_path"):
        if not settings.supabase_storage_bucket:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Supabase Storage is not configured",
            )
        response = supabase.storage.from_(
            settings.supabase_storage_bucket
        ).create_signed_url(asset["storage_path"], 3600)
        signed_url = response.get("signedURL") or response.get("signedUrl")
        if not signed_url:
            raise RuntimeError("Storage did not return a signed URL")
    return {
        **asset,
        "signed_url": signed_url,
        "ai_generated": asset.get("kind") == "infographic_image",
        "ai_image_enabled": (
            _ai_image_enabled() if asset.get("kind") == "infographic_card" else False
        ),
    }


@router.get("/mindmap/{asset_id}/outline", response_class=PlainTextResponse)
def get_mindmap_outline(
    asset_id: UUID,
    user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_client),
) -> PlainTextResponse:
    asset = _get_asset(supabase, asset_id, user.user_id)
    if asset.get("kind") != "mindmap":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Mind map not found",
        )
    if not isinstance(asset.get("content"), dict):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Mind map is not ready",
        )
    return PlainTextResponse(
        format_mindmap_outline(asset["content"]),
        media_type="text/markdown",
    )


@router.delete("/assets/{asset_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_asset(
    asset_id: UUID,
    user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_client),
) -> None:
    asset = _get_asset(supabase, asset_id, user.user_id)
    storage_path = asset.get("storage_path")
    if storage_path:
        if not settings.supabase_storage_bucket:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Supabase Storage is not configured",
            )
        supabase.storage.from_(settings.supabase_storage_bucket).remove([storage_path])

    (
        supabase.table("study_assets")
        .delete()
        .eq("id", str(asset_id))
        .eq("user_id", str(user.user_id))
        .execute()
    )


def _get_asset(supabase: Client, asset_id: UUID, user_id: UUID) -> dict[str, Any]:
    result = (
        supabase.table("study_assets")
        .select("*")
        .eq("id", str(asset_id))
        .eq("user_id", str(user_id))
        .execute()
    )
    if not result.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Study asset not found",
        )
    return result.data[0]


def _require_owned_subject(
    supabase: Client, subject_id: UUID, user_id: UUID
) -> None:
    result = (
        supabase.table("subjects")
        .select("id")
        .eq("id", str(subject_id))
        .eq("user_id", str(user_id))
        .execute()
    )
    if not result.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Subject not found",
        )


def _ai_image_enabled() -> bool:
    return bool(
        settings.enable_ai_image
        and settings.gemini_image_model.strip()
        and settings.gemini_api_key.strip()
        and settings.supabase_storage_bucket.strip()
    )
