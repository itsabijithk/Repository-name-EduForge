from types import SimpleNamespace

from fastapi.testclient import TestClient

from app import create_app


FRONTEND_ORIGIN = "https://project-wl108.vercel.app"


def make_test_app(origins):
    return create_app(
        SimpleNamespace(
            app_name="EduForge test",
            app_version="test",
            cors_allowed_origins=origins,
        )
    )


def test_production_origin_preflight_allows_credentials_and_auth_headers():
    client = TestClient(make_test_app([FRONTEND_ORIGIN]))

    response = client.options(
        "/auth/me",
        headers={
            "Origin": FRONTEND_ORIGIN,
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == FRONTEND_ORIGIN
    assert response.headers["access-control-allow-credentials"] == "true"
    assert "authorization" in response.headers["access-control-allow-headers"].lower()
    assert "content-type" in response.headers["access-control-allow-headers"].lower()
    assert "GET" in response.headers["access-control-allow-methods"]


def test_production_origin_actual_get_has_exact_cors_headers():
    client = TestClient(make_test_app([FRONTEND_ORIGIN]))

    response = client.get("/", headers={"Origin": FRONTEND_ORIGIN})

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == FRONTEND_ORIGIN
    assert response.headers["access-control-allow-credentials"] == "true"


def test_unlisted_origin_is_not_granted_cors_access():
    client = TestClient(make_test_app([FRONTEND_ORIGIN]))

    response = client.options(
        "/auth/me",
        headers={
            "Origin": "https://unlisted.example",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization",
        },
    )

    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers
