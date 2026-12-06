import logging
from functools import lru_cache
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel

from app.config import settings

logger = logging.getLogger(__name__)

bearer_scheme = HTTPBearer(auto_error=False)


class AuthenticatedUser(BaseModel):
    user_id: UUID
    email: str


@lru_cache(maxsize=8)
def _jwks_client(url: str) -> jwt.PyJWKClient:
    return jwt.PyJWKClient(url, cache_keys=True, timeout=5)


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> AuthenticatedUser:
    if credentials is None:
        raise _unauthorized("missing_bearer_token")

    token = credentials.credentials
    try:
        algorithm = jwt.get_unverified_header(token).get("alg")
    except jwt.PyJWTError as error:
        raise _unauthorized(
            f"invalid_token_header ({type(error).__name__})"
        ) from None

    if algorithm == "HS256":
        if not settings.supabase_jwt_secret:
            raise _unavailable("HS256_secret_not_configured")
        key: str | bytes = settings.supabase_jwt_secret
    elif algorithm in ("RS256", "ES256"):
        supabase_url = settings.supabase_url.rstrip("/")
        if not supabase_url:
            raise _unavailable("supabase_url_not_configured")
        jwks_url = f"{supabase_url}/auth/v1/.well-known/jwks.json"
        try:
            signing_key = _jwks_client(jwks_url).get_signing_key_from_jwt(token)
        except jwt.PyJWKClientConnectionError:
            raise _unavailable("jwks_endpoint_unavailable") from None
        except jwt.PyJWKClientError as error:
            raise _unauthorized(
                f"jwks_signing_key_unavailable ({type(error).__name__})"
            ) from None
        key = signing_key.key
    else:
        raise _unauthorized("unsupported_signing_algorithm")

    try:
        claims = jwt.decode(
            token,
            key,
            algorithms=[algorithm],
            options={"require": ["exp", "sub"]},
        )
    except jwt.PyJWTError as error:
        raise _unauthorized(
            f"token_verification_failed ({type(error).__name__})"
        ) from None

    subject = claims.get("sub")
    email = claims.get("email")
    if not isinstance(subject, str) or not isinstance(email, str) or not email:
        raise _unauthorized("required_claim_missing")

    try:
        user_id = UUID(subject)
    except ValueError:
        raise _unauthorized("invalid_subject_claim") from None

    return AuthenticatedUser(user_id=user_id, email=email)


def _unauthorized(reason: str) -> HTTPException:
    logger.warning("Supabase JWT verification failed: %s", reason)
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired bearer token",
        headers={"WWW-Authenticate": "Bearer"},
    )


def _unavailable(reason: str) -> HTTPException:
    logger.warning("Supabase JWT verification unavailable: %s", reason)
    return HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail="Authentication is not configured or keys are unavailable",
    )
