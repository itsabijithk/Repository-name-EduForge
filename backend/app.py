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
from routes.profiles import router as profiles_router
from routes.skills import router as skills_router
from routes.subjects import router as subjects_router

settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    yield
    await close_database()


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description="Academic and skill management API for EduForge.",
    lifespan=lifespan,
)

if settings.cors_allowed_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_allowed_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
    )

@app.exception_handler(SQLAlchemyError)
async def database_error_handler(_: Request, _exc: SQLAlchemyError):
    """Return a generic database failure without exposing SQL or driver details."""
    return JSONResponse(status_code=503, content={"detail": "Database unavailable"})


@app.get("/")
def root():
    return {"message": "EduForge backend is running"}


app.include_router(health_router)
app.include_router(auth_router)
app.include_router(profiles_router)
app.include_router(subjects_router)
app.include_router(assignments_router)
app.include_router(notes_router)
app.include_router(skills_router)
app.include_router(dashboard_router)
app.include_router(ai_router)
