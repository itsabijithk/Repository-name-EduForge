"""Supabase access-token verification for protected API routes."""

from dataclasses import dataclass
from functools import lru_cache
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWKClient, PyJWKClientConnectionError

from core.config import get_settings


bearer_scheme = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class AuthenticatedUser:
    id: UUID


@lru_cache(maxsize=4)
def _jwks_client(url: str) -> PyJWKClient:
    return PyJWKClient(url, cache_keys=True, lifespan=300, timeout=5)


def verify_access_token(token: str) -> AuthenticatedUser:
    settings = get_settings()
    if not settings.jwt_issuer:
        raise HTTPException(status_code=503, detail="Supabase Auth is not configured")
    if not token or len(token) > 8192:
        raise HTTPException(status_code=401, detail="Invalid or expired access token")

    try:
        header = jwt.get_unverified_header(token)
        algorithm = header.get("alg")
        if algorithm == "HS256":
            if not settings.supabase_jwt_secret:
                raise jwt.InvalidTokenError("HS256 verification is not configured")
            claims = jwt.decode(
                token,
                settings.supabase_jwt_secret,
                algorithms=["HS256"],
                audience="authenticated",
                issuer=settings.jwt_issuer,
                options={"require": ["exp", "sub"]},
            )
        else:
            if algorithm not in {"ES256", "RS256"}:
                raise jwt.InvalidTokenError("Unsupported signing algorithm")
            if not settings.jwks_url:
                raise HTTPException(status_code=503, detail="Supabase JWKS is not configured")
            signing_key = _jwks_client(settings.jwks_url).get_signing_key_from_jwt(token)
            claims = jwt.decode(
                token,
                signing_key.key,
                algorithms=["ES256", "RS256"],
                audience="authenticated",
                issuer=settings.jwt_issuer,
                options={"require": ["exp", "sub"]},
            )
        if claims.get("role") != "authenticated":
            raise jwt.InvalidTokenError("Access token does not carry the authenticated role")
        return AuthenticatedUser(id=UUID(claims["sub"]))
    except PyJWKClientConnectionError as exc:
        raise HTTPException(status_code=503, detail="Supabase Auth is unavailable") from exc
    except (jwt.PyJWTError, KeyError, ValueError, TypeError) as exc:
        raise HTTPException(status_code=401, detail="Invalid or expired access token") from exc


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> AuthenticatedUser:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=401,
            detail="Bearer access token required",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return verify_access_token(credentials.credentials)
