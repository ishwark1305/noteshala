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
            "aud": "authenticated",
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
            "aud": "authenticated",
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
            "aud": "authenticated",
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


def _configure_jwks(
    monkeypatch: pytest.MonkeyPatch,
    public_key: object,
) -> None:
    monkeypatch.setattr(auth.settings, "supabase_url", "https://project.supabase.co")
    monkeypatch.setattr(auth.settings, "supabase_jwt_secret", "")

    class FakeJwksClient:
        def get_signing_key_from_jwt(self, _token: str) -> SimpleNamespace:
            return SimpleNamespace(key=public_key)

    monkeypatch.setattr(auth, "_jwks_client", lambda _url: FakeJwksClient())


def _es256_token(
    private_key: ec.EllipticCurvePrivateKey,
    *,
    expires_at: datetime | None = None,
    audience: str = "authenticated",
) -> str:
    return jwt.encode(
        {
            "sub": str(uuid4()),
            "email": "student@example.com",
            "aud": audience,
            "exp": expires_at or datetime.now(timezone.utc) + timedelta(minutes=5),
        },
        private_key,
        algorithm="ES256",
        headers={"kid": "test-key"},
    )


def test_es256_token_is_verified_with_jwks(monkeypatch: pytest.MonkeyPatch) -> None:
    private_key = ec.generate_private_key(ec.SECP256R1())
    _configure_jwks(monkeypatch, private_key.public_key())
    token = _es256_token(private_key)

    user = auth.get_current_user(_credentials(token))

    assert user.email == "student@example.com"


def test_expired_es256_token_returns_generic_401_without_logging_token(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    private_key = ec.generate_private_key(ec.SECP256R1())
    _configure_jwks(monkeypatch, private_key.public_key())
    token = _es256_token(
        private_key,
        expires_at=datetime.now(timezone.utc) - timedelta(minutes=1),
    )

    with pytest.raises(HTTPException) as error:
        auth.get_current_user(_credentials(token))

    assert error.value.status_code == 401
    assert error.value.detail == "Invalid or expired bearer token"
    assert "Signature has expired" in caplog.text
    assert token not in caplog.text


def test_es256_token_with_wrong_audience_returns_401(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    private_key = ec.generate_private_key(ec.SECP256R1())
    _configure_jwks(monkeypatch, private_key.public_key())
    token = _es256_token(private_key, audience="other")

    with pytest.raises(HTTPException) as error:
        auth.get_current_user(_credentials(token))

    assert error.value.status_code == 401
    assert "Audience doesn't match" in caplog.text
    assert token not in caplog.text


def test_es256_token_signed_by_wrong_key_returns_401(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    signing_key = ec.generate_private_key(ec.SECP256R1())
    wrong_key = ec.generate_private_key(ec.SECP256R1())
    _configure_jwks(monkeypatch, wrong_key.public_key())
    token = _es256_token(signing_key)

    with pytest.raises(HTTPException) as error:
        auth.get_current_user(_credentials(token))

    assert error.value.status_code == 401
    assert "Signature verification failed" in caplog.text
    assert token not in caplog.text
