"""Minimal async adapter for OpenAI-compatible chat completion providers."""

import asyncio
import json
from dataclasses import dataclass
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener
from urllib.parse import urlsplit

from core.config import get_settings


MAX_PROVIDER_RESPONSE_BYTES = 2 * 1024 * 1024


class AIConfigurationError(RuntimeError):
    """Raised when the AI provider is not configured."""


class AIProviderError(RuntimeError):
    """Raised for provider or transport errors without exposing response bodies."""


@dataclass(frozen=True)
class AICompletion:
    response: str
    model: str
    provider: str
    input_tokens: int | None
    output_tokens: int | None


class _NoRedirectHandler(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, new_url):
        return None


def _complete_sync(messages: list[dict[str, str]]) -> AICompletion:
    settings = get_settings()
    if not settings.ai_api_key or not settings.ai_model:
        raise AIConfigurationError("AI provider is not configured")
    try:
        provider_url = urlsplit(settings.ai_api_base_url)
        _ = provider_url.port
    except ValueError as exc:
        raise AIConfigurationError("AI provider URL is invalid") from exc
    local_http_hosts = {"localhost", "127.0.0.1", "::1"}
    uses_https = provider_url.scheme == "https"
    uses_local_http = (
        provider_url.scheme == "http" and provider_url.hostname in local_http_hosts
    )
    if (
        not provider_url.hostname
        or not (uses_https or uses_local_http)
        or provider_url.username
        or provider_url.password
        or provider_url.query
        or provider_url.fragment
    ):
        raise AIConfigurationError("AI provider URL must use HTTPS")

    body = json.dumps(
        {"model": settings.ai_model, "messages": messages, "max_tokens": 2048}
    ).encode("utf-8")
    request = Request(
        f"{settings.ai_api_base_url}/chat/completions",
        data=body,
        headers={
            "Authorization": f"Bearer {settings.ai_api_key}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with build_opener(_NoRedirectHandler).open(request, timeout=45) as response:
            raw_payload = response.read(MAX_PROVIDER_RESPONSE_BYTES + 1)
            if len(raw_payload) > MAX_PROVIDER_RESPONSE_BYTES:
                raise AIProviderError("AI provider returned an oversized response")
            payload = json.loads(raw_payload)
    except (HTTPError, URLError, TimeoutError, OSError, json.JSONDecodeError) as exc:
        raise AIProviderError("AI provider is unavailable") from exc

    try:
        text = payload["choices"][0]["message"]["content"]
        if not isinstance(text, str) or not text.strip():
            raise ValueError("Empty completion")
        usage = payload.get("usage") or {}
        return AICompletion(
            response=text.strip(),
            model=str(payload.get("model") or settings.ai_model),
            provider=settings.ai_provider,
            input_tokens=_token_count(usage.get("prompt_tokens")),
            output_tokens=_token_count(usage.get("completion_tokens")),
        )
    except (KeyError, IndexError, TypeError, ValueError) as exc:
        raise AIProviderError("AI provider returned an invalid response") from exc


def _token_count(value) -> int | None:
    if value is None:
        return None
    count = int(value)
    return count if count >= 0 else None


async def complete(messages: list[dict[str, str]]) -> AICompletion:
    """Make a blocking stdlib HTTP request off the event loop."""
    try:
        return await asyncio.to_thread(_complete_sync, messages)
    except (AIConfigurationError, AIProviderError):
        raise
    except Exception as exc:
        raise AIProviderError("AI provider is unavailable") from exc
