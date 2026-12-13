from uuid import uuid4

from fastapi.testclient import TestClient

from app import app
from core import supabase_auth
from routes import auth as auth_routes


def _user_payload():
    return {
        "id": str(uuid4()),
        "email": "priya@example.edu",
        "user_metadata": {
            "display_name": "Priya Nair",
            "program": "B.Tech Computer Science",
            "semester": "Semester 5",
            "selected_subjects": [
                {"code": "CS401", "name": "Algorithms"},
            ],
        },
    }


def test_registration_maps_form_name_to_supabase_profile_trigger_metadata(monkeypatch):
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
                "program": "B.Tech Computer Science",
                "semester": "Semester 5",
                "selectedSubjects": [
                    {
                        "id": "sub-1",
                        "code": "CS401",
                        "name": "Algorithms",
                        "credits": 3,
                    }
                ],
            },
        )

    assert response.status_code == 201
    assert response.json()["access_token"] == "test-access-token"
    assert response.json()["user"]["fullName"] == "Priya Nair"
    assert response.json()["email_confirmation_required"] is False
    assert captured == {
        "email": "priya@example.edu",
        "password": "secure-pass",
        "user_metadata": {
            "display_name": "Priya Nair",
            "program": "B.Tech Computer Science",
            "semester": "Semester 5",
            "selected_subjects": [{"code": "CS401", "name": "Algorithms"}],
        },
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
