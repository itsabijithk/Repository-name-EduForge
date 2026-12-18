from uuid import uuid4

from fastapi.testclient import TestClient

from app import app
from core.auth import AuthenticatedUser, get_current_user
from core import supabase_auth
from routes import auth as auth_routes


def _user_payload():
    return {
        "id": str(uuid4()),
        "email": "priya@example.edu",
        "user_metadata": {
            "display_name": "Priya Nair",
        },
    }


def test_registration_only_submits_supported_display_name_metadata(monkeypatch):
    captured = {}
    user = _user_payload()

    def fake_signup(email, password, user_metadata):
        captured.update(
            email=email,
            password=password,
            user_metadata=user_metadata,
        )
        return {
            "access_token": "test-access-token",
            "token_type": "bearer",
            "user": user,
        }

    monkeypatch.setattr(auth_routes, "supabase_signup", fake_signup)
    with TestClient(app) as client:
        response = client.post(
            "/auth/register",
            json={
                "fullName": " Priya Nair ",
                "email": " PRIYA@example.edu ",
                "password": "secure-pass",
            },
        )

    assert response.status_code == 201
    assert response.json()["access_token"] == "test-access-token"
    assert response.json()["user"]["fullName"] == "Priya Nair"
    assert response.json()["email_confirmation_required"] is False
    assert captured == {
        "email": "priya@example.edu",
        "password": "secure-pass",
        "user_metadata": {"display_name": "Priya Nair"},
    }


def test_registration_reports_email_confirmation_without_a_session(monkeypatch):
    monkeypatch.setattr(
        auth_routes,
        "supabase_signup",
        lambda *_args: _user_payload(),
    )

    with TestClient(app) as client:
        response = client.post(
            "/auth/register",
            json={
                "fullName": "Priya Nair",
                "email": "priya@example.edu",
                "password": "secure-pass",
            },
        )

    assert response.status_code == 201
    assert response.json()["access_token"] is None
    assert response.json()["email_confirmation_required"] is True


def test_registration_does_not_expose_supabase_error_details(monkeypatch):
    def reject_signup(*_args):
        raise supabase_auth.SupabaseAuthRejected(400)

    monkeypatch.setattr(auth_routes, "supabase_signup", reject_signup)
    with TestClient(app) as client:
        response = client.post(
            "/auth/register",
            json={
                "fullName": "Priya Nair",
                "email": "priya@example.edu",
                "password": "secure-pass",
            },
        )

    assert response.status_code == 400
    assert response.json() == {"detail": "Supabase Auth rejected the request."}


def test_registration_rejects_deferred_academic_fields(monkeypatch):
    with TestClient(app) as client:
        response = client.post(
            "/auth/register",
            json={
                "fullName": "Priya Nair",
                "email": "priya@example.edu",
                "password": "secure-pass",
                "program": "Computer Science",
                "semester": 2,
                "selectedSubjects": [],
            },
        )
    assert response.status_code == 422


def test_login_returns_supabase_access_token(monkeypatch):
    monkeypatch.setattr(
        auth_routes,
        "supabase_login",
        lambda _email, _password: {
            "access_token": "test-access-token",
            "token_type": "bearer",
            "user": _user_payload(),
        },
    )

    with TestClient(app) as client:
        response = client.post(
            "/auth/login",
            json={"email": "priya@example.edu", "password": "secure-pass"},
        )

    assert response.status_code == 200
    assert response.json()["access_token"] == "test-access-token"
    assert response.json()["user"]["fullName"] == "Priya Nair"


def test_login_rejects_invalid_credentials(monkeypatch):
    def reject_login(*_args):
        raise supabase_auth.SupabaseAuthRejected(400)

    monkeypatch.setattr(auth_routes, "supabase_login", reject_login)
    with TestClient(app) as client:
        response = client.post(
            "/auth/login",
            json={"email": "priya@example.edu", "password": "wrong-pass"},
        )

    assert response.status_code == 401
    assert response.json() == {"detail": "Invalid email or password."}


def test_auth_endpoints_are_published_in_generated_openapi():
    with TestClient(app) as client:
        schema = client.get("/openapi.json").json()

    assert "/auth/register" in schema["paths"]
    assert "/auth/login" in schema["paths"]
    assert "post" in schema["paths"]["/auth/register"]
    assert "post" in schema["paths"]["/auth/login"]


def test_login_and_refresh_return_rotating_refresh_tokens(monkeypatch):
    payloads = [
        {
            "access_token": "first-access",
            "refresh_token": "first-refresh",
            "token_type": "bearer",
            "user": _user_payload(),
        },
        {
            "access_token": "rotated-access",
            "refresh_token": "rotated-refresh",
            "token_type": "bearer",
            "user": _user_payload(),
        },
    ]
    monkeypatch.setattr(auth_routes, "supabase_login", lambda *_args: payloads[0])
    captured = {}

    def fake_refresh(refresh_token):
        captured["refresh_token"] = refresh_token
        return payloads[1]

    monkeypatch.setattr(auth_routes, "supabase_refresh", fake_refresh)
    with TestClient(app) as client:
        login = client.post(
            "/auth/login",
            json={"email": "priya@example.edu", "password": "secure-pass"},
        )
        refreshed = client.post(
            "/auth/refresh", json={"refresh_token": "first-refresh"}
        )

    assert login.status_code == 200
    assert login.json()["refresh_token"] == "first-refresh"
    assert refreshed.status_code == 200
    assert refreshed.json()["access_token"] == "rotated-access"
    assert refreshed.json()["refresh_token"] == "rotated-refresh"
    assert captured == {"refresh_token": "first-refresh"}


def test_current_user_and_logout_require_a_verified_bearer(monkeypatch):
    user_id = uuid4()
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(user_id)
    signed_out = []
    monkeypatch.setattr(auth_routes, "supabase_logout", signed_out.append)
    try:
        with TestClient(app) as client:
            current = client.get(
                "/auth/me", headers={"Authorization": "Bearer valid-token"}
            )
            logout_response = client.post(
                "/auth/logout", headers={"Authorization": "Bearer valid-token"}
            )
            app.dependency_overrides.pop(get_current_user, None)
            unauthenticated = client.get("/auth/me")
    finally:
        app.dependency_overrides.pop(get_current_user, None)

    assert current.status_code == 200
    assert current.json() == {"id": str(user_id)}
    assert logout_response.status_code == 204
    assert signed_out == ["valid-token"]
    assert unauthenticated.status_code == 401


def test_password_reset_is_non_enumerating_and_completion_uses_recovery_token(monkeypatch):
    recovered = []
    updates = []
    monkeypatch.setattr(auth_routes, "supabase_recover", recovered.append)
    monkeypatch.setattr(
        auth_routes,
        "supabase_update_password",
        lambda token, password: updates.append((token, password)),
    )
    with TestClient(app) as client:
        request = client.post(
            "/auth/password-reset", json={"email": " Priya@example.edu "}
        )
        completion = client.post(
            "/auth/password-reset/complete",
            json={"access_token": "recovery-token", "password": "new-secure-pass"},
        )

    assert request.status_code == 202
    assert request.json() == {"message": "If an account exists, a reset email will be sent."}
    assert recovered == ["priya@example.edu"]
    assert completion.status_code == 200
    assert completion.json() == {"ok": True}
    assert updates == [("recovery-token", "new-secure-pass")]
