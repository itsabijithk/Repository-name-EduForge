from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app import app
from routes.messaging import AddMembersInput, GroupConversationInput, MessageInput


def test_message_input_trims_text_and_rejects_blank_or_oversized_content():
    assert MessageInput(content="  hello  ").content == "hello"
    with pytest.raises(ValidationError):
        MessageInput(content="   ")
    with pytest.raises(ValidationError):
        MessageInput(content="x" * 10001)


def test_group_input_rejects_blank_names_and_duplicate_members():
    with pytest.raises(ValidationError):
        GroupConversationInput(name="  ")
    member_id = uuid4()
    with pytest.raises(ValidationError):
        GroupConversationInput(name="Study group", member_ids=[member_id, member_id])
    with pytest.raises(ValidationError):
        AddMembersInput(member_ids=[])


def test_messaging_routes_require_a_verified_bearer_token():
    client = TestClient(app)
    for path in ("/messaging/students?q=student", "/messaging/conversations"):
        response = client.get(path)
        assert response.status_code == 401


def test_messaging_api_contract_is_registered():
    paths = app.openapi()["paths"]
    assert "/messaging/students" in paths
    assert "/messaging/direct" in paths
    assert "/messaging/groups" in paths
    assert "/messaging/conversations/{conversation_id}/messages" in paths
    assert "post" in paths["/messaging/conversations/{conversation_id}/read"]
