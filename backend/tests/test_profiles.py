import asyncio
from datetime import datetime, timezone
from uuid import uuid4

import pytest
from fastapi import HTTPException

from core.auth import AuthenticatedUser
from routes.profiles import ProfileUpdate, get_my_profile, update_my_profile


class FakeResult:
    def __init__(self, row):
        self.row = row

    def mappings(self):
        return self

    def one_or_none(self):
        return self.row


class FakeSession:
    def __init__(self, row):
        self.row = row
        self.statement = None
        self.params = None

    async def execute(self, statement, params):
        self.statement = str(statement)
        self.params = params
        return FakeResult(self.row)


def profile_row(user_id):
    now = datetime.now(timezone.utc)
    return {
        "id": user_id,
        "display_name": "Student",
        "avatar_url": None,
        "created_at": now,
        "updated_at": now,
    }


def test_get_profile_is_scoped_to_verified_user():
    user_id = uuid4()
    session = FakeSession(profile_row(user_id))

    result = asyncio.run(get_my_profile(AuthenticatedUser(user_id), session))

    assert result.id == user_id
    assert "WHERE id = :user_id" in session.statement
    assert session.params == {"user_id": str(user_id)}


def test_update_profile_only_updates_allowed_fields_for_verified_user():
    user_id = uuid4()
    session = FakeSession(profile_row(user_id))

    result = asyncio.run(
        update_my_profile(
            ProfileUpdate(display_name="  New Name  "),
            AuthenticatedUser(user_id),
            session,
        )
    )

    assert result.id == user_id
    assert "UPDATE public.profiles SET display_name = :display_name" in session.statement
    assert "WHERE id = :user_id" in session.statement
    assert session.params == {"display_name": "New Name", "user_id": str(user_id)}


def test_missing_profile_returns_not_found():
    with pytest.raises(HTTPException) as error:
        asyncio.run(get_my_profile(AuthenticatedUser(uuid4()), FakeSession(None)))

    assert error.value.status_code == 404
