"""Small server-side adapter for Supabase Auth signup and password login."""

import json
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from core.config import get_settings


MAX_AUTH_RESPONSE_BYTES = 1024 * 1024


class SupabaseAuthConfigurationError(RuntimeError):
    """Raised when the Supabase Auth endpoint or API key is not configured."""


class SupabaseAuthRejected(RuntimeError):
    """Raised when Supabase Auth rejects a client request."""

    def __init__(self, status_code: int):
        super().__init__(status_code)
        self.status_code = status_code


class SupabaseAuthUnavailable(RuntimeError):
    """Raised for Supabase Auth transport or response failures."""


class _NoRedirectHandler(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, new_url):
        return None


def _auth_request(
    path: str,
    payload: dict,
    *,
    method: str = "POST",
    access_token: str | None = None,
    allow_empty: bool = False,
) -> dict:
    settings = get_settings()
    if not settings.supabase_url or not settings.supabase_auth_api_key:
        raise SupabaseAuthConfigurationError

    try:
        parsed_url = urlsplit(settings.supabase_url)
        _ = parsed_url.port
    except ValueError as exc:
        raise SupabaseAuthConfigurationError from exc

    local_http_hosts = {"localhost", "127.0.0.1", "::1"}
    uses_https = parsed_url.scheme == "https"
    uses_local_http = (
        parsed_url.scheme == "http" and parsed_url.hostname in local_http_hosts
    )
    if (
        not parsed_url.hostname
        or not (uses_https or uses_local_http)
        or parsed_url.username
        or parsed_url.password
        or parsed_url.path
        or parsed_url.query
        or parsed_url.fragment
    ):
        raise SupabaseAuthConfigurationError

    headers = {
        "apikey": settings.supabase_auth_api_key,
        "Accept": "application/json",
        "Content-Type": "application/json",
    }
    if access_token:
        headers["Authorization"] = f"Bearer {access_token}"

    request = Request(
        f"{settings.supabase_url}/auth/v1/{path}",
        data=json.dumps(payload).encode("utf-8") if payload is not None else None,
        headers=headers,
        method=method,
    )

    try:
        with build_opener(_NoRedirectHandler).open(request, timeout=10) as response:
            raw_response = response.read(MAX_AUTH_RESPONSE_BYTES + 1)
    except HTTPError as exc:
        exc.close()
        raise SupabaseAuthRejected(exc.code) from exc
    except (URLError, TimeoutError, OSError) as exc:
        raise SupabaseAuthUnavailable from exc

    if len(raw_response) > MAX_AUTH_RESPONSE_BYTES:
        raise SupabaseAuthUnavailable
    if not raw_response and allow_empty:
        return {}
    try:
        response_payload = json.loads(raw_response)
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise SupabaseAuthUnavailable from exc
    if not isinstance(response_payload, dict):
        raise SupabaseAuthUnavailable
    return response_payload


def signup(email: str, password: str, user_metadata: dict) -> dict:
    settings = get_settings()
    redirect_url = getattr(settings, "auth_redirect_url", "")
    path = "signup"
    if redirect_url:
        path += "?" + urlencode({"redirect_to": redirect_url})
    return _auth_request(
        path,
        {"email": email, "password": password, "data": user_metadata},
    )


def login(email: str, password: str) -> dict:
    return _auth_request(
        "token?grant_type=password", {"email": email, "password": password}
    )


def refresh(refresh_token: str) -> dict:
    return _auth_request(
        "token?grant_type=refresh_token", {"refresh_token": refresh_token}
    )


def recover(email: str) -> dict:
    settings = get_settings()
    redirect_url = getattr(settings, "auth_redirect_url", "")
    if not redirect_url:
        raise SupabaseAuthConfigurationError
    path = "recover?" + urlencode({"redirect_to": redirect_url})
    return _auth_request(path, {"email": email})


def logout(access_token: str) -> dict:
    return _auth_request("logout", {}, access_token=access_token, allow_empty=True)


def update_password(access_token: str, password: str) -> dict:
    return _auth_request(
        "user", {"password": password}, method="PUT", access_token=access_token
    )
