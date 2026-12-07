import asyncio
from datetime import datetime, timezone
from uuid import uuid4

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from core.auth import AuthenticatedUser
from routes.ai import list_ai_history
from routes.assignments import AssignmentCreate, create_assignment
from routes.dashboard import dashboard_summary
from routes.notes import NoteCreate, create_note
from routes.subjects import SubjectInput, create_subject, list_subjects


class FakeResult:
    def __init__(self, rows=(), scalar=None):
        self.rows = list(rows)
        self.scalar = scalar

    def mappings(self):
        return self

    def all(self):
        return self.rows

    def one_or_none(self):
        return self.rows[0] if self.rows else None

    def one(self):
        return self.rows[0]

    def scalar_one_or_none(self):
        return self.scalar


class FakeNestedTransaction:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *_args):
        return False


class FakeSession:
    def __init__(self, responses):
        self.responses = iter(responses)
        self.calls = []

    def begin_nested(self):
        return FakeNestedTransaction()

    async def execute(self, statement, params):
        self.calls.append((str(statement), params))
        return next(self.responses)


def test_subject_list_scopes_and_paginates_by_verified_user():
    user_id = uuid4()
    session = FakeSession([FakeResult()])

    result = asyncio.run(
        list_subjects(AuthenticatedUser(user_id), session, limit=12, offset=24)
    )

    sql, params = session.calls[0]
    assert result == []
    assert "WHERE user_id = :user_id" in sql
    assert params == {"user_id": str(user_id), "limit": 12, "offset": 24}


def test_create_subject_uses_token_user_id_and_validated_fields():
    user_id = uuid4()
    now = datetime.now(timezone.utc)
    session = FakeSession(
        [
            FakeResult(
                [
                    {
                        "id": uuid4(),
                        "user_id": user_id,
                        "name": "Biology",
                        "description": None,
                        "color": None,
                        "created_at": now,
                        "updated_at": now,
                    }
                ]
            )
        ]
    )

    result = asyncio.run(
        create_subject(SubjectInput(name=" Biology "), AuthenticatedUser(user_id), session)
    )

    sql, params = session.calls[0]
    assert result.name == "Biology"
    assert "INSERT INTO public.subjects" in sql
    assert params["user_id"] == str(user_id)
    assert set(SubjectInput(name="Biology").model_dump()) == {
        "name",
        "description",
        "color",
    }
    with pytest.raises(ValidationError):
        SubjectInput(name="Biology", user_id=str(uuid4()))


def test_assignment_create_checks_subject_and_uses_token_owner():
    user_id, subject_id = uuid4(), uuid4()
    now = datetime.now(timezone.utc)
    session = FakeSession(
        [
            FakeResult(scalar=subject_id),
            FakeResult(
                [
                    {
                        "id": uuid4(),
                        "user_id": user_id,
                        "subject_id": subject_id,
                        "title": "Read chapter",
                        "description": None,
                        "due_at": None,
                        "status": "pending",
                        "priority": "medium",
                        "completed_at": None,
                        "created_at": now,
                        "updated_at": now,
                    }
                ]
            ),
        ]
    )

    result = asyncio.run(
        create_assignment(
            AssignmentCreate(title="Read chapter", subject_id=subject_id),
            AuthenticatedUser(user_id),
            session,
        )
    )

    assert result.subject_id == subject_id
    assert len(session.calls) == 2
    assert session.calls[0][1] == {"id": str(subject_id), "user_id": str(user_id)}
    assert session.calls[1][1]["user_id"] == str(user_id)


def test_note_create_rejects_subject_outside_caller_scope():
    user_id, subject_id = uuid4(), uuid4()
    session = FakeSession([FakeResult(scalar=None)])

    with pytest.raises(HTTPException) as error:
        asyncio.run(
            create_note(
                NoteCreate(title="Notes", subject_id=subject_id),
                AuthenticatedUser(user_id),
                session,
            )
        )

    assert error.value.status_code == 404
    assert len(session.calls) == 1
    assert session.calls[0][1] == {"id": str(subject_id), "user_id": str(user_id)}


def test_dashboard_and_ai_history_scope_queries_to_token_user():
    user_id = uuid4()
    dashboard_session = FakeSession(
        [
            FakeResult(
                [
                    {
                        "subject_count": 0,
                        "assignment_count": 0,
                        "pending_assignment_count": 0,
                        "in_progress_assignment_count": 0,
                        "completed_assignment_count": 0,
                        "overdue_assignment_count": 0,
                        "skill_count": 0,
                        "latest_skill_progress_count": 0,
                    }
                ]
            )
        ]
    )
    history_session = FakeSession([FakeResult()])

    summary = asyncio.run(dashboard_summary(AuthenticatedUser(user_id), dashboard_session))
    history = asyncio.run(
        list_ai_history(
            AuthenticatedUser(user_id), history_session, task_type=None, limit=10, offset=5
        )
    )

    assert summary.subject_count == 0
    assert history == []
    assert dashboard_session.calls[0][1] == {"user_id": str(user_id)}
    assert history_session.calls[0][1] == {
        "user_id": str(user_id),
        "limit": 10,
        "offset": 5,
    }
