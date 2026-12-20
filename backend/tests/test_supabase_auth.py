import json
from types import SimpleNamespace

import pytest

from core import supabase_auth


class FakeResponse:
    def __init__(self, payload):
        self.payload = json.dumps(payload).encode("utf-8")

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self, limit):
        assert limit == supabase_auth.MAX_AUTH_RESPONSE_BYTES + 1
        return self.payload


class FakeOpener:
    def __init__(self, payload):
        self.payload = payload
        self.request = None
        self.timeout = None

    def open(self, request, timeout):
        self.request = request
        self.timeout = timeout
        return FakeResponse(self.payload)


def test_signup_uses_configured_supabase_auth_endpoint_and_api_key(monkeypatch):
    opener = FakeOpener({"id": "test-user"})
    monkeypatch.setattr(
        supabase_auth,
        "get_settings",
        lambda: SimpleNamespace(
            supabase_url="https://project.example",
            supabase_auth_api_key="publishable-test-key",
        ),
    )
    monkeypatch.setattr(
        supabase_auth, "build_opener", lambda *_handlers: opener
    )

    response = supabase_auth.signup(
        "priya@example.edu",
        "secure-pass",
        {"display_name": "Priya Nair"},
    )

    assert response == {"id": "test-user"}
    assert opener.request.full_url == "https://project.example/auth/v1/signup"
    assert opener.request.get_header("Apikey") == "publishable-test-key"
    assert json.loads(opener.request.data) == {
        "email": "priya@example.edu",
        "password": "secure-pass",
        "data": {"display_name": "Priya Nair"},
    }


def test_auth_requires_url_and_api_key_before_making_a_request(monkeypatch):
    monkeypatch.setattr(
        supabase_auth,
        "get_settings",
        lambda: SimpleNamespace(
            supabase_url="https://project.example",
            supabase_auth_api_key="",
        ),
    )
    monkeypatch.setattr(
        supabase_auth,
        "build_opener",
        lambda *_handlers: (_ for _ in ()).throw(
            AssertionError("Auth request must not be sent")
        ),
    )

    with pytest.raises(supabase_auth.SupabaseAuthConfigurationError):
        supabase_auth.signup("priya@example.edu", "secure-pass", {})


def test_auth_rejects_non_https_remote_supabase_url(monkeypatch):
    monkeypatch.setattr(
        supabase_auth,
        "get_settings",
        lambda: SimpleNamespace(
            supabase_url="http://project.example",
            supabase_auth_api_key="publishable-test-key",
        ),
    )

    with pytest.raises(supabase_auth.SupabaseAuthConfigurationError):
        supabase_auth.signup("priya@example.edu", "secure-pass", {})
