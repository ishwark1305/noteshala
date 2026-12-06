from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials

from app import auth

TEST_SECRET = "test-jwt-secret-for-unit-tests-32-bytes"


@pytest.fixture
def configured_jwt_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(auth.settings, "supabase_jwt_secret", TEST_SECRET)


def _credentials(token: str) -> HTTPAuthorizationCredentials:
    return HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)


def test_valid_token_returns_user(configured_jwt_secret: None) -> None:
    user_id = uuid4()
    token = jwt.encode(
        {
            "sub": str(user_id),
            "email": "student@example.com",
            "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
        },
        TEST_SECRET,
        algorithm="HS256",
    )

    user = auth.get_current_user(_credentials(token))

    assert user.user_id == user_id
    assert user.email == "student@example.com"


def test_invalid_token_returns_401_and_does_not_log_token(
    configured_jwt_secret: None,
    caplog: pytest.LogCaptureFixture,
) -> None:
    token = "not-a-valid-token"
    with pytest.raises(HTTPException) as error:
        auth.get_current_user(_credentials(token))

    assert error.value.status_code == 401
    assert "invalid_token_header" in caplog.text
    assert token not in caplog.text


def test_expired_token_returns_401(configured_jwt_secret: None) -> None:
    token = jwt.encode(
        {
            "sub": str(uuid4()),
            "email": "student@example.com",
            "exp": datetime.now(timezone.utc) - timedelta(minutes=1),
        },
        TEST_SECRET,
        algorithm="HS256",
    )

    with pytest.raises(HTTPException) as error:
        auth.get_current_user(_credentials(token))

    assert error.value.status_code == 401


@pytest.mark.parametrize("algorithm", ["RS256", "ES256"])
def test_public_key_tokens_are_verified_with_jwks(
    algorithm: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    if algorithm == "RS256":
        private_key = rsa.generate_private_key(
            public_exponent=65537,
            key_size=2048,
        )
    else:
        private_key = ec.generate_private_key(ec.SECP256R1())
    public_key = private_key.public_key()
    user_id = uuid4()
    token = jwt.encode(
        {
            "sub": str(user_id),
            "email": "student@example.com",
            "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
        },
        private_key,
        algorithm=algorithm,
        headers={"kid": "test-key"},
    )
    requested_urls: list[str] = []

    class FakeJwksClient:
        def get_signing_key_from_jwt(self, received_token: str):
            assert received_token == token
            return SimpleNamespace(key=public_key)

    def create_jwks_client(url: str) -> FakeJwksClient:
        requested_urls.append(url)
        return FakeJwksClient()

    monkeypatch.setattr(auth.settings, "supabase_url", "https://project.supabase.co/")
    monkeypatch.setattr(auth.settings, "supabase_jwt_secret", "")
    monkeypatch.setattr(auth, "_jwks_client", create_jwks_client)

    user = auth.get_current_user(_credentials(token))

    assert user.user_id == user_id
    assert user.email == "student@example.com"
    assert requested_urls == [
        "https://project.supabase.co/auth/v1/.well-known/jwks.json"
    ]
