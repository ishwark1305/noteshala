from typing import Any
from pathlib import PurePosixPath
from uuid import UUID, uuid4

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    Form,
    HTTPException,
    UploadFile,
    status,
)
from supabase import Client

from app.auth import AuthenticatedUser, get_current_user
from app.config import settings
from app.db import get_supabase_client
from app.ingest import ingest_source
from app.schemas import SourcePaste, SourceRead
from app.security import ValidatedUpload, log_security_event, validate_file

router = APIRouter(prefix="/sources", tags=["sources"])


@router.post("/upload", response_model=SourceRead, status_code=status.HTTP_201_CREATED)
async def upload_source(
    background_tasks: BackgroundTasks,
    file: UploadFile,
    subject_id: UUID = Form(),
    user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_client),
) -> SourceRead:
    _get_subject(supabase, subject_id, user.user_id)
    try:
        validated = await validate_file(file)
    except HTTPException as error:
        log_security_event(
            user.user_id, "upload_rejected", str(error.detail), supabase=supabase
        )
        raise

    source_id = uuid4()
    filename = _safe_filename(file.filename)
    storage_path = _storage_path(user.user_id, subject_id, source_id, filename)
    _upload_to_storage(supabase, storage_path, validated)
    source = _insert_source(
        supabase,
        source_id=source_id,
        user=user,
        subject_id=subject_id,
        file_name=filename,
        file_type=validated.file_type,
        storage_path=storage_path,
    )
    background_tasks.add_task(ingest_source, source.id, user.user_id)
    return source


@router.post("/paste", response_model=SourceRead, status_code=status.HTTP_201_CREATED)
def paste_source(
    payload: SourcePaste,
    background_tasks: BackgroundTasks,
    user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_client),
) -> SourceRead:
    _get_subject(supabase, payload.subject_id, user.user_id)

    source_id = uuid4()
    filename = _safe_filename(payload.title)
    storage_path = _storage_path(
        user.user_id, payload.subject_id, source_id, f"{filename}.txt"
    )
    _upload_to_storage(
        supabase,
        storage_path,
        ValidatedUpload(
            content=payload.text.encode("utf-8"),
            file_type="paste",
            content_type="text/plain; charset=utf-8",
        ),
    )
    source = _insert_source(
        supabase,
        source_id=source_id,
        user=user,
        subject_id=payload.subject_id,
        file_name=filename,
        file_type="paste",
        storage_path=storage_path,
    )
    background_tasks.add_task(ingest_source, source.id, user.user_id)
    return source


@router.get("", response_model=list[SourceRead])
def list_sources(
    subject_id: UUID | None = None,
    user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_client),
) -> list[SourceRead]:
    query = supabase.table("sources").select("*").eq("user_id", str(user.user_id))
    if subject_id is not None:
        query = query.eq("subject_id", str(subject_id))
    result = query.execute()
    return [SourceRead.model_validate(row) for row in result.data]


@router.get("/{source_id}/status", response_model=SourceRead)
def source_status(
    source_id: UUID,
    user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_client),
) -> SourceRead:
    result = (
        supabase.table("sources")
        .select("*")
        .eq("id", str(source_id))
        .eq("user_id", str(user.user_id))
        .execute()
    )
    return SourceRead.model_validate(_first_row(result.data, "source"))


@router.delete("/{source_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_source(
    source_id: UUID,
    user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_client),
) -> None:
    source = _get_source(supabase, source_id, user.user_id)
    if source.get("storage_path"):
        _get_storage(supabase).remove([source["storage_path"]])

    assets = (
        supabase.table("study_assets")
        .select("id,source_ids")
        .eq("user_id", str(user.user_id))
        .eq("subject_id", str(source["subject_id"]))
        .execute()
    )
    for asset in assets.data or []:
        asset_source_ids = asset.get("source_ids")
        if asset_source_ids is None or str(source_id) in {
            str(asset_source_id) for asset_source_id in asset_source_ids
        }:
            (
                supabase.table("study_assets")
                .update(
                    {
                        "status": "stale",
                        "error_message": "Notes changed",
                    }
                )
                .eq("id", str(asset["id"]))
                .eq("user_id", str(user.user_id))
                .execute()
            )

    (
        supabase.table("sources")
        .delete()
        .eq("id", str(source_id))
        .eq("user_id", str(user.user_id))
        .execute()
    )


def _get_subject(
    supabase: Client, subject_id: UUID, user_id: UUID
) -> dict[str, Any]:
    result = (
        supabase.table("subjects")
        .select("id")
        .eq("id", str(subject_id))
        .eq("user_id", str(user_id))
        .execute()
    )
    return _first_row(result.data, "subject")


def _get_source(
    supabase: Client, source_id: UUID, user_id: UUID
) -> dict[str, Any]:
    result = (
        supabase.table("sources")
        .select("*")
        .eq("id", str(source_id))
        .eq("user_id", str(user_id))
        .execute()
    )
    return _first_row(result.data, "source")


def _insert_source(
    supabase: Client,
    *,
    source_id: UUID,
    user: AuthenticatedUser,
    subject_id: UUID,
    file_name: str,
    file_type: str,
    storage_path: str,
) -> SourceRead:
    result = (
        supabase.table("sources")
        .insert(
            {
                "id": str(source_id),
                "user_id": str(user.user_id),
                "subject_id": str(subject_id),
                "file_name": file_name,
                "file_type": file_type,
                "storage_path": storage_path,
                "status": "uploaded",
            }
        )
        .execute()
    )
    return SourceRead.model_validate(_first_row(result.data, "source"))


def _upload_to_storage(
    supabase: Client, storage_path: str, upload: ValidatedUpload
) -> None:
    if not settings.supabase_storage_bucket:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Supabase Storage is not configured",
        )
    _get_storage(supabase).upload(
        storage_path,
        upload.content,
        {
            "content-type": upload.content_type,
            "upsert": "false",
        },
    )


def _get_storage(supabase: Client):
    if not settings.supabase_storage_bucket:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Supabase Storage is not configured",
        )
    return supabase.storage.from_(settings.supabase_storage_bucket)


def _storage_path(user_id: UUID, subject_id: UUID, source_id: UUID, filename: str) -> str:
    return f"{user_id}/{subject_id}/{source_id}_{filename}"


def _safe_filename(filename: str | None) -> str:
    name = PurePosixPath((filename or "").replace("\\", "/")).name
    safe_name = "".join(
        character if character.isalnum() or character in "._-" else "_"
        for character in name
    ).strip("._")
    return safe_name[:255] or "upload"


def _first_row(rows: list[dict[str, Any]], resource: str) -> dict[str, Any]:
    if not rows:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"{resource.capitalize()} not found",
        )
    return rows[0]
