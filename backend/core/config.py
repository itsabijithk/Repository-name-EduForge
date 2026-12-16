"""Application settings loaded from environment variables or a local .env file."""

from functools import lru_cache
import os
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import load_dotenv


_ENV_FILE = Path(__file__).resolve().parents[1] / ".env"


def _parse_cors_origins(raw_value: str) -> list[str]:
    origins = []
    for value in raw_value.split(","):
        origin = value.strip().rstrip("/")
        if not origin:
            continue
        try:
            parsed = urlsplit(origin)
            _ = parsed.port
        except ValueError as exc:
            raise ValueError("CORS_ALLOWED_ORIGINS contains an invalid origin") from exc
        if (
            parsed.scheme not in {"http", "https"}
            or not parsed.hostname
            or any(character.isspace() for character in origin)
            or parsed.username
            or parsed.password
            or parsed.path
            or parsed.query
            or parsed.fragment
            or "*" in origin
        ):
            raise ValueError("CORS_ALLOWED_ORIGINS must contain exact HTTP(S) origins")
        origins.append(origin)
    return list(dict.fromkeys(origins))


class Settings:
    """Environment-backed application settings. Secrets must stay server-side."""

    def __init__(self) -> None:
        # Load the backend-local file for direct Python/Uvicorn starts as well.
        # Existing process variables take precedence, as they do in production.
        load_dotenv(_ENV_FILE, override=False)
        self.app_name = os.getenv("APP_NAME", "EduForge API")
        self.app_version = os.getenv("APP_VERSION", "0.1.0")
        self.environment = os.getenv("ENVIRONMENT", "development")
        self.database_url = os.getenv("DATABASE_URL", "")
        self.database_pool_mode = os.getenv("DATABASE_POOL_MODE", "session").lower()
        self.supabase_url = os.getenv("SUPABASE_URL", "").rstrip("/")
        self.supabase_auth_api_key = os.getenv("SUPABASE_AUTH_API_KEY", "")
        self.supabase_jwt_secret = os.getenv("SUPABASE_JWT_SECRET", "")
        self.supabase_jwks_url = os.getenv("SUPABASE_JWKS_URL", "")
        self.ai_api_key = os.getenv("AI_API_KEY", "")
        self.ai_api_base_url = os.getenv(
            "AI_API_BASE_URL", "https://api.openai.com/v1"
        ).rstrip("/")
        self.ai_model = os.getenv("AI_MODEL", "")
        self.ai_provider = os.getenv("AI_PROVIDER", "openai-compatible")
        cors_allowed_origins = os.getenv("CORS_ALLOWED_ORIGINS", "").strip()
        # The static frontend's documented local preview origin is allowed by
        # default in development. Production deployments must configure their
        # exact HTTPS origin explicitly.
        if not cors_allowed_origins and self.environment == "development":
            cors_allowed_origins = "http://127.0.0.1:5500"
        self.cors_allowed_origins = _parse_cors_origins(
            cors_allowed_origins
        )

    @property
    def jwt_issuer(self) -> str:
        return f"{self.supabase_url}/auth/v1" if self.supabase_url else ""

    @property
    def jwks_url(self) -> str:
        if self.supabase_jwks_url:
            return self.supabase_jwks_url
        return f"{self.jwt_issuer}/.well-known/jwks.json" if self.jwt_issuer else ""


@lru_cache
def get_settings() -> Settings:
    """Return cached settings so configuration is consistent within a process."""
    return Settings()
