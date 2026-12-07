"""Async PostgreSQL connection management and RLS-scoped request sessions."""

import json
from contextlib import asynccontextmanager
from functools import lru_cache
from typing import AsyncIterator

from fastapi import Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError
from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import NullPool

from core.auth import AuthenticatedUser, get_current_user
from core.config import get_settings


class DatabaseNotConfigured(RuntimeError):
    """Raised when database access is requested without a configured URL."""


def _async_database_url(raw_url: str, transaction_pooler: bool = False) -> str:
    if not raw_url:
        raise DatabaseNotConfigured("DATABASE_URL is not configured")
    url = make_url(raw_url)
    if url.drivername in {"postgres", "postgresql"}:
        url = url.set(drivername="postgresql+asyncpg")
    if url.drivername != "postgresql+asyncpg":
        raise ValueError("DATABASE_URL must use PostgreSQL")
    query = dict(url.query)
    query.pop("sslmode", None)
    query["ssl"] = "require"
    if transaction_pooler:
        query["prepared_statement_cache_size"] = "0"
    url = url.set(query=query)
    return url.render_as_string(hide_password=False)


@lru_cache(maxsize=1)
def get_engine():
    """Create one process-wide async engine; credentials are never logged."""
    settings = get_settings()
    transaction_pooler = settings.database_pool_mode == "transaction"
    if settings.database_pool_mode not in {"direct", "session", "transaction"}:
        raise ValueError("DATABASE_POOL_MODE must be direct, session, or transaction")
    options = {
        "pool_pre_ping": True,
        "connect_args": {"ssl": "require"},
    }
    if transaction_pooler:
        options["poolclass"] = NullPool
        options["connect_args"]["statement_cache_size"] = 0
    else:
        options.update({"pool_size": 5, "max_overflow": 2})
    return create_async_engine(
        _async_database_url(settings.database_url, transaction_pooler),
        **options,
    )


@lru_cache(maxsize=1)
def get_session_factory():
    return async_sessionmaker(get_engine(), expire_on_commit=False)


async def close_database() -> None:
    """Dispose pooled connections during application shutdown."""
    if get_engine.cache_info().currsize:
        await get_engine().dispose()
    get_session_factory.cache_clear()
    get_engine.cache_clear()


async def get_health_db() -> AsyncIterator[AsyncSession]:
    """Yield an unprivileged session used only for connectivity checks."""
    try:
        factory = get_session_factory()
    except (DatabaseNotConfigured, ValueError, ArgumentError) as exc:
        raise HTTPException(status_code=503, detail="Database unavailable") from exc
    async with factory() as session:
        yield session


@asynccontextmanager
async def user_database_session(user: AuthenticatedUser) -> AsyncIterator[AsyncSession]:
    """Open a transaction-scoped session under the verified authenticated role."""
    try:
        factory = get_session_factory()
    except (DatabaseNotConfigured, ValueError, ArgumentError) as exc:
        raise HTTPException(status_code=503, detail="Database unavailable") from exc

    claims = {"sub": str(user.id), "role": "authenticated", "aud": "authenticated"}
    async with factory() as session:
        async with session.begin():
            # set_config('role', ...) is the transactional form of SET ROLE and
            # remains a SELECT, which the SQLAlchemy asyncpg dialect can prepare.
            await session.execute(
                text("SELECT set_config('role', 'authenticated', true)")
            )
            await session.execute(
                text("SELECT set_config('request.jwt.claims', :claims, true)"),
                {"claims": json.dumps(claims)},
            )
            await session.execute(
                text("SELECT set_config('request.jwt.claim.sub', :subject, true)"),
                {"subject": str(user.id)},
            )
            yield session


async def get_user_db(
    user: AuthenticatedUser = Depends(get_current_user),
) -> AsyncIterator[AsyncSession]:
    """FastAPI dependency for user-scoped, transaction-scoped database work."""
    async with user_database_session(user) as session:
        yield session
