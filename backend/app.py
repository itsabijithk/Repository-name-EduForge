from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from core.config import get_settings
from core.database import close_database
from routes.ai import router as ai_router
from routes.assignments import router as assignments_router
from routes.auth import router as auth_router
from routes.dashboard import router as dashboard_router
from routes.health import router as health_router
from routes.notes import router as notes_router
from routes.messaging import router as messaging_router
from routes.profiles import router as profiles_router
from routes.skills import router as skills_router
from routes.subjects import router as subjects_router


def create_app(settings_override=None) -> FastAPI:
    """Build the API with its configured exact-origin CORS policy."""
    settings = settings_override or get_settings()

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        yield
        await close_database()

    application = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description="Academic and skill management API for EduForge.",
        lifespan=lifespan,
    )

    if settings.cors_allowed_origins:
        application.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_allowed_origins,
            allow_credentials=False,
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
            allow_headers=["Authorization", "Content-Type"],
        )

    @application.exception_handler(SQLAlchemyError)
    async def database_error_handler(_: Request, _exc: SQLAlchemyError):
        """Return a generic database failure without exposing SQL or driver details."""
        return JSONResponse(status_code=503, content={"detail": "Database unavailable"})

    @application.get("/")
    def root():
        return {"message": "EduForge backend is running"}

    application.include_router(health_router)
    application.include_router(auth_router)
    application.include_router(profiles_router)
    application.include_router(subjects_router)
    application.include_router(assignments_router)
    application.include_router(notes_router)
    application.include_router(skills_router)
    application.include_router(dashboard_router)
    application.include_router(ai_router)
    application.include_router(messaging_router)
    return application


app = create_app()
