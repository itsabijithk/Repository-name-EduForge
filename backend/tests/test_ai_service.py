import asyncio
import io
import json
from types import SimpleNamespace
from urllib.error import HTTPError

import pytest

from core import ai


class FakeResponse:
    def __init__(self, payload):
        self.payload = json.dumps(payload).encode("utf-8")

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self, size=-1):
        return self.payload if size < 0 else self.payload[:size]


class OversizedResponse(FakeResponse):
    def read(self, size=-1):
        if size < 0:
            return b"x" * (ai.MAX_PROVIDER_RESPONSE_BYTES + 1)
        return b"x" * size


class FakeOpener:
    def __init__(self, response):
        self.response = response
        self.request = None
        self.timeout = None

    def open(self, request, timeout):
        self.request = request
        self.timeout = timeout
        if isinstance(self.response, Exception):
            raise self.response
        return self.response


def test_complete_sends_authenticated_request_and_parses_usage(monkeypatch):
    opener = FakeOpener(
        FakeResponse(
            {
                "model": "configured-model",
                "choices": [{"message": {"content": " A useful answer "}}],
                "usage": {"prompt_tokens": 11, "completion_tokens": 7},
            }
        )
    )
    monkeypatch.setattr(ai, "build_opener", lambda *_handlers: opener)
    monkeypatch.setattr(
        ai,
        "get_settings",
        lambda: SimpleNamespace(
            ai_api_key="test-only-key",
            ai_api_base_url="https://provider.example/v1",
            ai_model="configured-model",
            ai_provider="test-provider",
        ),
    )

    result = asyncio.run(ai.complete([{"role": "user", "content": "Explain cells"}]))

    assert opener.request.full_url == "https://provider.example/v1/chat/completions"
    assert opener.request.get_header("Authorization") == "Bearer test-only-key"
    assert opener.timeout == 45
    assert result.response == "A useful answer"
    assert result.input_tokens == 11
    assert result.output_tokens == 7
    assert result.provider == "test-provider"


def test_complete_requires_key_and_model(monkeypatch):
    monkeypatch.setattr(
        ai,
        "get_settings",
        lambda: SimpleNamespace(
            ai_api_key="",
            ai_api_base_url="https://provider.example/v1",
            ai_model="",
            ai_provider="test-provider",
        ),
    )

    with pytest.raises(ai.AIConfigurationError):
        asyncio.run(ai.complete([{"role": "user", "content": "Hello"}]))


def test_complete_rejects_nonlocal_http_provider_urls(monkeypatch):
    monkeypatch.setattr(
        ai,
        "get_settings",
        lambda: SimpleNamespace(
            ai_api_key="test-only-key",
            ai_api_base_url="http://provider.example/v1",
            ai_model="configured-model",
            ai_provider="test-provider",
        ),
    )

    with pytest.raises(ai.AIConfigurationError):
        asyncio.run(ai.complete([{"role": "user", "content": "Hello"}]))


def test_provider_error_response_body_is_not_exposed(monkeypatch):
    opener = FakeOpener(
        HTTPError(
            "https://provider.example/v1/chat/completions",
            401,
            "Unauthorized",
            {},
            io.BytesIO(b"provider response includes private data"),
        )
    )
    monkeypatch.setattr(ai, "build_opener", lambda *_handlers: opener)
    monkeypatch.setattr(
        ai,
        "get_settings",
        lambda: SimpleNamespace(
            ai_api_key="test-only-key",
            ai_api_base_url="https://provider.example/v1",
            ai_model="configured-model",
            ai_provider="test-provider",
        ),
    )

    with pytest.raises(ai.AIProviderError) as error:
        asyncio.run(ai.complete([{"role": "user", "content": "Hello"}]))

    assert "private data" not in str(error.value)


def test_oversized_provider_response_is_rejected(monkeypatch):
    opener = FakeOpener(OversizedResponse({}))
    monkeypatch.setattr(ai, "build_opener", lambda *_handlers: opener)
    monkeypatch.setattr(
        ai,
        "get_settings",
        lambda: SimpleNamespace(
            ai_api_key="test-only-key",
            ai_api_base_url="https://provider.example/v1",
            ai_model="configured-model",
            ai_provider="test-provider",
        ),
    )

    with pytest.raises(ai.AIProviderError, match="oversized"):
        asyncio.run(ai.complete([{"role": "user", "content": "Hello"}]))
