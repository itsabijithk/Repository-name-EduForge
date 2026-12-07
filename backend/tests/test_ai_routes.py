import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from uuid import uuid4

import pytest
from fastapi import HTTPException

from core import ai as ai_service
from core.ai import AICompletion
from core.auth import AuthenticatedUser
from routes import ai as ai_routes


class FakeSession:
    async def execute(self, statement):
        assert "SELECT 1 FROM public.ai_history LIMIT 0" in str(statement)


def test_ai_history_is_written_for_verified_user_after_provider_completion(monkeypatch):
    user_id = uuid4()
    user = AuthenticatedUser(user_id)
    sessions = []
    events = []
    persisted = {}
    now = datetime.now(timezone.utc)

    @asynccontextmanager
    async def fake_user_session(session_user):
        assert session_user.id == user_id
        session = FakeSession()
        sessions.append(session)
        try:
            yield session
        finally:
            events.append("session_closed")

    async def fake_complete(messages):
        assert messages[0]["role"] == "system"
        events.append("provider_completed")
        return AICompletion(
            response="A useful answer",
            model="test-model",
            provider="test-provider",
            input_tokens=12,
            output_tokens=8,
        )

    async def fake_execute_returning(session, statement, params):
        assert session is sessions[1]
        assert "INSERT INTO public.ai_history" in statement
        persisted.update(params)
        events.append("history_inserted")
        return [
            {
                "id": uuid4(),
                "user_id": user_id,
                "task_type": "chat",
                "prompt": params["prompt"],
                "response": params["response"],
                "provider": params["provider"],
                "model": params["model"],
                "input_tokens": params["input_tokens"],
                "output_tokens": params["output_tokens"],
                "created_at": now,
            }
        ]

    monkeypatch.setattr(ai_routes, "user_database_session", fake_user_session)
    monkeypatch.setattr(ai_routes, "complete", fake_complete)
    monkeypatch.setattr(ai_routes, "execute_returning", fake_execute_returning)

    result = asyncio.run(
        ai_routes._create_history(
            "chat",
            '[{"role": "user", "content": "Help"}]',
            [{"role": "user", "content": "Help"}],
            user,
        )
    )

    assert len(sessions) == 2
    assert sessions[0] is not sessions[1]
    assert events.index("session_closed") < events.index("provider_completed")
    assert events.index("provider_completed") < events.index("history_inserted")
    assert persisted["user_id"] == str(user_id)
    assert persisted["task_type"] == "chat"
    assert result.user_id == user_id
    assert result.response == "A useful answer"


@pytest.mark.parametrize(
    "provider_error, status_code",
    [
        (ai_service.AIConfigurationError("not configured"), 503),
        (ai_service.AIProviderError("provider unavailable"), 502),
    ],
)
def test_failed_ai_provider_does_not_write_history(
    monkeypatch, provider_error, status_code
):
    user_id = uuid4()
    insert_calls = []

    @asynccontextmanager
    async def fake_user_session(_user):
        yield FakeSession()

    async def failed_completion(_messages):
        raise provider_error

    async def record_insert(*args, **kwargs):
        insert_calls.append((args, kwargs))
        return []

    monkeypatch.setattr(ai_routes, "user_database_session", fake_user_session)
    monkeypatch.setattr(ai_routes, "complete", failed_completion)
    monkeypatch.setattr(ai_routes, "execute_returning", record_insert)

    with pytest.raises(HTTPException) as error:
        asyncio.run(
            ai_routes._create_history(
                "chat",
                "Prompt",
                [{"role": "user", "content": "Prompt"}],
                AuthenticatedUser(user_id),
            )
        )

    assert error.value.status_code == status_code
    assert insert_calls == []
