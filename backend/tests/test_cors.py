from types import SimpleNamespace

from fastapi.testclient import TestClient

from app import create_app
from core.config import Settings


FRONTEND_ORIGIN = "http://127.0.0.1:5500"


def test_development_defaults_to_only_documented_local_frontend_origin(monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "development")
    monkeypatch.setenv("CORS_ALLOWED_ORIGINS", "")
    assert Settings().cors_allowed_origins == [FRONTEND_ORIGIN]


def _app():
    return create_app(SimpleNamespace(
        app_name="EduForge API",
        app_version="test",
        cors_allowed_origins=[FRONTEND_ORIGIN],
    ))


def test_cors_preflight_allows_configured_origin_headers_and_method():
    with TestClient(_app()) as client:
        response = client.options(
            "/subjects",
            headers={
                "Origin": FRONTEND_ORIGIN,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization,content-type",
            },
        )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == FRONTEND_ORIGIN
    assert "authorization" in response.headers["access-control-allow-headers"].lower()
    assert "content-type" in response.headers["access-control-allow-headers"].lower()


def test_cors_preflight_allows_put_for_existing_frontend_client():
    with TestClient(_app()) as client:
        response = client.options(
            "/subjects/subject-id",
            headers={
                "Origin": FRONTEND_ORIGIN,
                "Access-Control-Request-Method": "PUT",
                "Access-Control-Request-Headers": "authorization,content-type",
            },
        )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == FRONTEND_ORIGIN


def test_cors_rejects_unlisted_origin_preflight():
    with TestClient(_app()) as client:
        response = client.options(
            "/subjects",
            headers={
                "Origin": "https://attacker.example",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization,content-type",
            },
        )
    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers


def test_cors_does_not_allow_unlisted_origin_on_normal_response():
    with TestClient(_app()) as client:
        response = client.get("/health", headers={"Origin": "https://attacker.example"})
    assert response.status_code == 200
    assert "access-control-allow-origin" not in response.headers


def test_production_cors_reads_exact_vercel_origin_from_environment(monkeypatch):
    origin = "https://eduforge-preview.vercel.app"
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("CORS_ALLOWED_ORIGINS", origin)
    app = create_app(Settings())

    with TestClient(app) as client:
        allowed = client.options(
            "/subjects",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "authorization,content-type",
            },
        )
        rejected = client.get("/health", headers={"Origin": "https://attacker.example"})

    assert allowed.status_code == 200
    assert allowed.headers["access-control-allow-origin"] == origin
    assert rejected.status_code == 200
    assert "access-control-allow-origin" not in rejected.headers
