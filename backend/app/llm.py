import base64
import binascii
import json
import logging
import time
from functools import lru_cache
from typing import Any, Callable, TypeVar

from google import genai
from google.genai import types

from app.config import settings

logger = logging.getLogger(__name__)

_MAX_ATTEMPTS = 3
_EMBED_BATCH_SIZE = 50
_RETRY_BASE_SECONDS = 1
T = TypeVar("T")


@lru_cache(maxsize=1)
def _client() -> genai.Client:
    if not settings.gemini_api_key:
        raise RuntimeError("GEMINI_API_KEY must be configured")

    return genai.Client(
        api_key=settings.gemini_api_key,
        http_options=types.HttpOptions(
            timeout=settings.gemini_timeout_seconds * 1000
        ),
    )


def _retry_request(request: Callable[[], T]) -> T:
    for attempt in range(_MAX_ATTEMPTS):
        try:
            return request()
        except Exception as error:
            if attempt == _MAX_ATTEMPTS - 1:
                logger.error("Gemini request failed after %d attempts", _MAX_ATTEMPTS)
                raise RuntimeError("Gemini request failed after retries") from error
            time.sleep(_RETRY_BASE_SECONDS * (2**attempt))

    raise RuntimeError("Gemini request failed without a result")


def generate_json(prompt: str, schema_hint: str) -> Any:
    if not settings.gemini_model:
        raise RuntimeError("GEMINI_MODEL must be configured")

    full_prompt = (
        f"{prompt}\n\nReturn only valid JSON matching this schema:\n{schema_hint}"
    )
    response = _retry_request(
        lambda: _client().models.generate_content(
            model=settings.gemini_model,
            contents=full_prompt,
            config=types.GenerateContentConfig(response_mime_type="application/json"),
        )
    )
    if not response.text:
        raise ValueError("Gemini returned an empty JSON response")

    try:
        return json.loads(response.text)
    except json.JSONDecodeError as error:
        raise ValueError("Gemini returned invalid JSON") from error


def embed_texts(texts: list[str]) -> list[list[float]]:
    if not texts:
        return []
    if not settings.gemini_embed_model:
        raise RuntimeError("GEMINI_EMBED_MODEL must be configured")

    embeddings: list[list[float]] = []
    for start in range(0, len(texts), _EMBED_BATCH_SIZE):
        batch = texts[start : start + _EMBED_BATCH_SIZE]
        response = _retry_request(
            lambda batch=batch: _client().models.embed_content(
                model=settings.gemini_embed_model,
                contents=batch,
                config=types.EmbedContentConfig(
                    output_dimensionality=settings.embed_dim
                ),
            )
        )
        batch_embeddings = [
            [float(value) for value in embedding.values]
            for embedding in response.embeddings or []
        ]
        if len(batch_embeddings) != len(batch):
            raise ValueError("Gemini returned an unexpected number of embeddings")
        if any(len(embedding) != settings.embed_dim for embedding in batch_embeddings):
            raise ValueError(
                f"Gemini embeddings must have {settings.embed_dim} dimensions"
            )
        embeddings.extend(batch_embeddings)

    return embeddings


def generate_image(prompt: str, aspect_ratio: str = "3:4") -> bytes:
    if not settings.gemini_image_model:
        raise RuntimeError("GEMINI_IMAGE_MODEL must be configured")

    response = _retry_request(
        lambda: _client().models.generate_content(
            model=settings.gemini_image_model,
            contents=prompt,
            config=types.GenerateContentConfig(
                response_modalities=["TEXT", "IMAGE"],
                image_config=types.ImageConfig(
                    aspect_ratio=aspect_ratio,
                    output_mime_type="image/png",
                ),
            ),
        )
    )
    parts = getattr(response, "parts", None)
    if not parts:
        parts = [
            part
            for candidate in getattr(response, "candidates", None) or []
            for part in getattr(getattr(candidate, "content", None), "parts", None)
            or []
        ]
    for part in parts or []:
        inline_data = getattr(part, "inline_data", None)
        if inline_data is None:
            continue
        image_data = getattr(inline_data, "data", None)
        mime_type = getattr(inline_data, "mime_type", None)
        if isinstance(image_data, str):
            try:
                image_data = base64.b64decode(image_data, validate=True)
            except (binascii.Error, ValueError) as error:
                raise ValueError("Gemini returned invalid inline image data") from error
        if (
            isinstance(image_data, bytes)
            and mime_type == "image/png"
            and image_data.startswith(b"\x89PNG\r\n\x1a\n")
        ):
            return image_data
    raise ValueError("Gemini did not return a valid PNG image part")


def ocr_image(image_bytes: bytes) -> str:
    if not settings.gemini_model:
        raise RuntimeError("GEMINI_MODEL must be configured")
    if image_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        mime_type = "image/png"
    elif image_bytes.startswith(b"\xff\xd8\xff"):
        mime_type = "image/jpeg"
    else:
        raise ValueError("OCR input must be a PNG or JPEG image")

    image = types.Part.from_bytes(data=image_bytes, mime_type=mime_type)
    response = _retry_request(
        lambda: _client().models.generate_content(
            model=settings.gemini_model,
            contents=[
                "Extract all readable text from this study material. "
                "Return only the extracted text.",
                image,
            ],
        )
    )
    if not response.text:
        return ""
    return response.text.strip()
