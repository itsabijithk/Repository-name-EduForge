from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from fastapi import HTTPException

from core import auth


def test_verify_hs256_supabase_token(monkeypatch):
    user_id = uuid4()
    secret = "test-only-secret-with-enough-length"
    monkeypatch.setattr(
        auth,
        "get_settings",
        lambda: SimpleNamespace(
            jwt_issuer="https://example.supabase.co/auth/v1",
            supabase_jwt_secret=secret,
            jwks_url="",
        ),
    )
    token = jwt.encode(
        {
            "sub": str(user_id),
            "aud": "authenticated",
            "role": "authenticated",
            "iss": "https://example.supabase.co/auth/v1",
            "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
        },
        secret,
        algorithm="HS256",
    )

    assert auth.verify_access_token(token).id == user_id


def test_rejects_token_with_wrong_issuer(monkeypatch):
    secret = "test-only-secret-with-enough-length"
    monkeypatch.setattr(
        auth,
        "get_settings",
        lambda: SimpleNamespace(
            jwt_issuer="https://example.supabase.co/auth/v1",
            supabase_jwt_secret=secret,
            jwks_url="",
        ),
    )
    token = jwt.encode(
        {
            "sub": str(uuid4()),
            "aud": "authenticated",
            "role": "authenticated",
            "iss": "https://attacker.invalid/auth/v1",
            "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
        },
        secret,
        algorithm="HS256",
    )

    with pytest.raises(HTTPException) as error:
        auth.verify_access_token(token)
    assert error.value.status_code == 401


def test_verifies_asymmetric_supabase_token_without_network(monkeypatch):
    user_id = uuid4()
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_key = private_key.public_key()
    monkeypatch.setattr(
        auth,
        "get_settings",
        lambda: SimpleNamespace(
            jwt_issuer="https://example.supabase.co/auth/v1",
            supabase_jwt_secret="",
            jwks_url="https://example.supabase.co/auth/v1/.well-known/jwks.json",
        ),
    )

    class FakeJwksClient:
        def get_signing_key_from_jwt(self, _token):
            return SimpleNamespace(key=public_key)

    monkeypatch.setattr(auth, "_jwks_client", lambda _url: FakeJwksClient())
    token = jwt.encode(
        {
            "sub": str(user_id),
            "aud": "authenticated",
            "role": "authenticated",
            "iss": "https://example.supabase.co/auth/v1",
            "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
        },
        private_key,
        algorithm="RS256",
        headers={"kid": "test-key"},
    )

    assert auth.verify_access_token(token).id == user_id


def _mock_es256_verification(monkeypatch, claim_changes=None):
    user_id = uuid4()
    issuer = "https://example.supabase.co/auth/v1"
    jwks_url = issuer + "/.well-known/jwks.json"
    private_key = ec.generate_private_key(ec.SECP256R1())
    public_key = private_key.public_key()
    now = datetime.now(timezone.utc)
    claims = {
        "sub": str(user_id),
        "aud": "authenticated",
        "role": "authenticated",
        "iss": issuer,
        "exp": now + timedelta(minutes=5),
    }
    if claim_changes:
        claims.update(claim_changes)

    class FakeJwksClient:
        def __init__(self):
            self.requested_token = None

        def get_signing_key_from_jwt(self, token):
            self.requested_token = token
            return SimpleNamespace(key=public_key)

    client = FakeJwksClient()
    monkeypatch.setattr(
        auth,
        "get_settings",
        lambda: SimpleNamespace(
            jwt_issuer=issuer,
            supabase_jwt_secret="",
            jwks_url=jwks_url,
        ),
    )
    monkeypatch.setattr(auth, "_jwks_client", lambda url: client)
    token = jwt.encode(
        claims,
        private_key,
        algorithm="ES256",
        headers={"kid": "test-es256-key"},
    )
    return user_id, jwks_url, token, client


def test_verifies_es256_supabase_token_using_mocked_jwks(monkeypatch):
    user_id, jwks_url, token, client = _mock_es256_verification(monkeypatch)

    assert auth.verify_access_token(token).id == user_id
    assert client.requested_token == token
    assert jwks_url.endswith("/auth/v1/.well-known/jwks.json")


@pytest.mark.parametrize(
    "claim_changes",
    [
        {"iss": "https://attacker.invalid/auth/v1"},
        {"aud": "other-audience"},
        {"exp": datetime.now(timezone.utc) - timedelta(minutes=1)},
        {"sub": "not-a-uuid"},
    ],
)
def test_rejects_es256_tokens_with_invalid_issuer_audience_expiry_or_subject(
    monkeypatch, claim_changes
):
    _user_id, _jwks_url, token, _client = _mock_es256_verification(
        monkeypatch, claim_changes
    )

    with pytest.raises(HTTPException) as error:
        auth.verify_access_token(token)
    assert error.value.status_code == 401


def test_rejects_non_user_supabase_role(monkeypatch):
    secret = "test-only-secret-with-enough-length"
    monkeypatch.setattr(
        auth,
        "get_settings",
        lambda: SimpleNamespace(
            jwt_issuer="https://example.supabase.co/auth/v1",
            supabase_jwt_secret=secret,
            jwks_url="",
        ),
    )
    token = jwt.encode(
        {
            "sub": str(uuid4()),
            "aud": "authenticated",
            "role": "service_role",
            "iss": "https://example.supabase.co/auth/v1",
            "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
        },
        secret,
        algorithm="HS256",
    )

    with pytest.raises(HTTPException) as error:
        auth.verify_access_token(token)
    assert error.value.status_code == 401


def test_rejects_token_without_expiry(monkeypatch):
    secret = "test-only-secret-with-enough-length"
    monkeypatch.setattr(
        auth,
        "get_settings",
        lambda: SimpleNamespace(
            jwt_issuer="https://example.supabase.co/auth/v1",
            supabase_jwt_secret=secret,
            jwks_url="",
        ),
    )
    token = jwt.encode(
        {
            "sub": str(uuid4()),
            "aud": "authenticated",
            "role": "authenticated",
            "iss": "https://example.supabase.co/auth/v1",
        },
        secret,
        algorithm="HS256",
    )

    with pytest.raises(HTTPException) as error:
        auth.verify_access_token(token)
    assert error.value.status_code == 401


def test_rejects_unsupported_algorithm_without_fetching_jwks(monkeypatch):
    monkeypatch.setattr(
        auth,
        "get_settings",
        lambda: SimpleNamespace(
            jwt_issuer="https://example.supabase.co/auth/v1",
            supabase_jwt_secret="",
            jwks_url="https://example.supabase.co/auth/v1/.well-known/jwks.json",
        ),
    )
    monkeypatch.setattr(
        auth,
        "_jwks_client",
        lambda _url: (_ for _ in ()).throw(AssertionError("unexpected network lookup")),
    )
    token = jwt.encode(
        {
            "sub": str(uuid4()),
            "aud": "authenticated",
            "role": "authenticated",
            "iss": "https://example.supabase.co/auth/v1",
        },
        key="",
        algorithm="none",
    )

    with pytest.raises(HTTPException) as error:
        auth.verify_access_token(token)
    assert error.value.status_code == 401
