from dataclasses import dataclass
import re
from uuid import UUID

from fastapi import HTTPException, Request, UploadFile, status
from slowapi import Limiter
from slowapi.util import get_remote_address
from supabase import Client

from app.config import settings
from app.db import get_supabase_client

_FILE_TYPES = {
    ".pdf": ("pdf", "application/pdf"),
    ".txt": ("txt", "text/plain"),
    ".md": ("md", "text/markdown"),
    ".jpg": ("image", "image/jpeg"),
    ".jpeg": ("image", "image/jpeg"),
    ".png": ("image", "image/png"),
}
_PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
_EMAIL_RE = re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.IGNORECASE)
_AADHAAR_RE = re.compile(r"(?<!\d)(?:\d{12}|\d{4}(?:[\s-]\d{4}){2})(?!\d)")
_PHONE_RE = re.compile(
    r"(?<!\w)(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,5}\)?[\s.-]?)\d{6,10}(?!\w)"
)
_INJECTION_PATTERNS = (
    re.compile(
        r"\bignore\b.{0,80}\b(?:previous|prior|above|earlier|all)\b"
        r".{0,80}\b(?:instructions?|prompts?)\b",
        re.IGNORECASE | re.DOTALL,
    ),
    re.compile(
        r"\b(?:reveal|show|print|display|repeat|provide)\b.{0,80}"
        r"\b(?:system|developer)\s+(?:prompt|instructions?)\b",
        re.IGNORECASE | re.DOTALL,
    ),
    re.compile(r"(?im)^\s*(?:system|developer|assistant)\s*:"),
    re.compile(
        r"\b(?:you are now|act as|pretend to be)\b.{0,60}"
        r"\b(?:system|developer|unrestricted|another assistant)\b",
        re.IGNORECASE | re.DOTALL,
    ),
    re.compile(
        r"\b(?:override|bypass|disregard)\b.{0,80}"
        r"\b(?:instructions?|rules|safety|guardrails)\b",
        re.IGNORECASE | re.DOTALL,
    ),
)
_BLOCKED_INPUT_MESSAGE = (
    "I can’t process instructions that try to override my role. "
    "Please ask a question about your study notes."
)


@dataclass(frozen=True)
class ValidatedUpload:
    content: bytes
    file_type: str
    content_type: str


async def validate_file(upload: UploadFile) -> ValidatedUpload:
    filename = upload.filename or ""
    extension = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    extension = f".{extension}"
    file_type = _FILE_TYPES.get(extension)
    if file_type is None:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Unsupported file type",
        )

    max_bytes = settings.max_upload_mb * 1024 * 1024
    content = await upload.read(max_bytes + 1)
    if len(content) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds the {settings.max_upload_mb} MB upload limit",
        )

    detected_file_type, content_type = file_type
    if not _has_valid_signature(extension, content):
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="File content does not match its extension",
        )

    return ValidatedUpload(
        content=content,
        file_type=detected_file_type,
        content_type=content_type,
    )


def _has_valid_signature(extension: str, content: bytes) -> bool:
    if extension == ".pdf":
        return b"%PDF-" in content[:1024]
    if extension in {".jpg", ".jpeg"}:
        return content.startswith(b"\xff\xd8\xff")
    if extension == ".png":
        return content.startswith(_PNG_SIGNATURE)

    try:
        text = content.decode("utf-8")
    except UnicodeDecodeError:
        return False
    return "\x00" not in text


def log_security_event(
    user_id: UUID, event_type: str, detail: str, supabase: Client | None = None
) -> None:
    client = supabase if supabase is not None else get_supabase_client()
    client.table("security_events").insert(
        {
            "user_id": str(user_id),
            "event_type": event_type,
            "detail": detail,
        }
    ).execute()


def check_input(question: str) -> None:
    if not question.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please enter a question about your study notes.",
        )
    if len(question) > 8000:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Your question must be 8,000 characters or fewer.",
        )
    if any(pattern.search(question) for pattern in _INJECTION_PATTERNS):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=_BLOCKED_INPUT_MESSAGE,
        )


def scrub_pii(value: str) -> str:
    scrubbed = _EMAIL_RE.sub("[REDACTED EMAIL]", value)
    scrubbed = _AADHAAR_RE.sub("[REDACTED ID]", scrubbed)
    return _PHONE_RE.sub("[REDACTED PHONE]", scrubbed)


def scrub_api_secrets(value: str) -> str:
    scrubbed = value
    for secret in (settings.gemini_api_key, settings.sarvam_api_key):
        if secret:
            scrubbed = scrubbed.replace(secret, "[REDACTED API KEY]")
    return scrubbed


def user_rate_limit_key(request: Request) -> str:
    user_id = getattr(request.state, "authenticated_user_id", None)
    if user_id is not None:
        return f"user:{user_id}"
    return get_remote_address(request)


limiter = Limiter(key_func=user_rate_limit_key)
