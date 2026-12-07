from fastapi.testclient import TestClient

from app import app
from core.database import get_health_db


class HealthySession:
    async def execute(self, _statement):
        return 1


class FailedSession:
    async def execute(self, _statement):
        raise RuntimeError("private database diagnostic")


async def healthy_session():
    yield HealthySession()


async def failed_session():
    yield FailedSession()


def test_existing_root_and_liveness_routes_are_preserved():
    with TestClient(app) as client:
        assert client.get("/").json() == {"message": "EduForge backend is running"}
        assert client.get("/health").json() == {"status": "ok"}


def test_database_health_reports_success_without_details():
    app.dependency_overrides[get_health_db] = healthy_session
    try:
        with TestClient(app) as client:
            response = client.get("/health/database")
        assert response.status_code == 200
        assert response.json() == {"status": "ok", "database": "connected"}
    finally:
        app.dependency_overrides.pop(get_health_db, None)


def test_database_health_reports_safe_unavailable_response():
    app.dependency_overrides[get_health_db] = failed_session
    try:
        with TestClient(app) as client:
            response = client.get("/health/database")
        assert response.status_code == 503
        assert response.json() == {"detail": "Database unavailable"}
    finally:
        app.dependency_overrides.pop(get_health_db, None)
