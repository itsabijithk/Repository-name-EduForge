import asyncio
import json
from uuid import uuid4

import pytest

from core.auth import AuthenticatedUser
from core import database
from core.database import DatabaseNotConfigured, _async_database_url


def test_database_url_uses_async_postgresql_driver():
    result = _async_database_url(
        "postgresql://student:secret@db.example.test:5432/postgres?sslmode=require"
    )
    assert result.startswith("postgresql+asyncpg://student:")
    assert "ssl=require" in result
    assert "sslmode" not in result


def test_transaction_pooler_disables_prepared_statement_caches():
    result = _async_database_url(
        "postgresql://student:secret@pooler.example.test:6543/postgres",
        transaction_pooler=True,
    )
    assert "prepared_statement_cache_size=0" in result


def test_database_url_rejects_non_postgresql_scheme():
    with pytest.raises(ValueError, match="PostgreSQL"):
        _async_database_url("sqlite:///local.db")


def test_missing_database_url_is_reported():
    with pytest.raises(DatabaseNotConfigured):
        _async_database_url("")


class _FakeTransaction:
    def __init__(self, session):
        self.session = session

    async def __aenter__(self):
        self.session.transaction_started = True
        return self

    async def __aexit__(self, exc_type, _exc, _traceback):
        self.session.transaction_exception = exc_type
        self.session.transaction_finished = True
        return False


class _FakeSession:
    def __init__(self):
        self.statements = []
        self.transaction_started = False
        self.transaction_finished = False
        self.transaction_exception = None
        self.closed = False

    async def __aenter__(self):
        return self

    async def __aexit__(self, _exc_type, _exc, _traceback):
        self.closed = True

    def begin(self):
        return _FakeTransaction(self)

    async def execute(self, statement, params=None):
        self.statements.append((str(statement), params or {}))


def test_user_database_session_sets_rls_identity_in_one_transaction(monkeypatch):
    session = _FakeSession()
    monkeypatch.setattr(database, "get_session_factory", lambda: lambda: session)
    user_id = uuid4()

    async def exercise():
        async with database.user_database_session(AuthenticatedUser(id=user_id)) as yielded:
            assert yielded is session
            assert session.transaction_started
            assert not session.closed

    asyncio.run(exercise())

    assert session.transaction_finished
    assert session.transaction_exception is None
    assert session.closed
    assert len(session.statements) == 3
    assert session.statements[0][1] == {}
    assert "set_config('role', 'authenticated', true)" in session.statements[0][0]
    claims = json.loads(session.statements[1][1]["claims"])
    assert claims == {
        "sub": str(user_id),
        "role": "authenticated",
        "aud": "authenticated",
    }
    assert session.statements[2][1] == {"subject": str(user_id)}


def test_user_database_session_rolls_back_on_request_failure(monkeypatch):
    session = _FakeSession()
    monkeypatch.setattr(database, "get_session_factory", lambda: lambda: session)

    async def exercise():
        with pytest.raises(RuntimeError, match="request failed"):
            async with database.user_database_session(
                AuthenticatedUser(id=uuid4())
            ):
                raise RuntimeError("request failed")

    asyncio.run(exercise())

    assert session.transaction_finished
    assert session.transaction_exception is RuntimeError
    assert session.closed
