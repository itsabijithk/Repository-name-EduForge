from core import config


def test_settings_load_backend_env_file_when_process_variable_is_missing(
    tmp_path, monkeypatch
):
    env_file = tmp_path / ".env"
    env_file.write_text(
        "APP_NAME=EduForge Test File\nSUPABASE_URL=https://test-project.supabase.co\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(config, "_ENV_FILE", env_file)
    monkeypatch.delenv("APP_NAME", raising=False)
    monkeypatch.delenv("SUPABASE_URL", raising=False)

    settings = config.Settings()

    assert settings.app_name == "EduForge Test File"
    assert settings.supabase_url == "https://test-project.supabase.co"


def test_process_environment_takes_precedence_over_env_file(tmp_path, monkeypatch):
    env_file = tmp_path / ".env"
    env_file.write_text("APP_NAME=File Value\n", encoding="utf-8")
    monkeypatch.setattr(config, "_ENV_FILE", env_file)
    monkeypatch.setenv("APP_NAME", "Process Value")

    assert config.Settings().app_name == "Process Value"


def test_jwks_url_defaults_from_supabase_url_and_jwt_secret_stays_blank(
    tmp_path, monkeypatch
):
    env_file = tmp_path / ".env"
    env_file.write_text(
        "SUPABASE_URL=https://test-project.supabase.co/\n"
        "SUPABASE_JWKS_URL=\n"
        "SUPABASE_JWT_SECRET=\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(config, "_ENV_FILE", env_file)
    for key in ("SUPABASE_URL", "SUPABASE_JWKS_URL", "SUPABASE_JWT_SECRET"):
        monkeypatch.delenv(key, raising=False)

    settings = config.Settings()

    assert settings.jwks_url == (
        "https://test-project.supabase.co/auth/v1/.well-known/jwks.json"
    )
    assert settings.supabase_jwt_secret == ""


def test_supabase_auth_api_key_is_loaded_from_environment(tmp_path, monkeypatch):
    env_file = tmp_path / ".env"
    env_file.write_text(
        "SUPABASE_AUTH_API_KEY=publishable-test-key\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(config, "_ENV_FILE", env_file)
    monkeypatch.delenv("SUPABASE_AUTH_API_KEY", raising=False)

    assert config.Settings().supabase_auth_api_key == "publishable-test-key"


def test_cors_origins_are_exact_deduplicated_and_normalized():
    assert config._parse_cors_origins(
        " https://app.example.edu/,https://app.example.edu,http://localhost:3000 "
    ) == ["https://app.example.edu", "http://localhost:3000"]


def test_cors_origins_reject_wildcards_and_paths():
    import pytest

    with pytest.raises(ValueError):
        config._parse_cors_origins("*")
    with pytest.raises(ValueError):
        config._parse_cors_origins("https://app.example.edu/path")


def test_settings_load_auth_redirect_url_and_database_pool_mode(tmp_path, monkeypatch):
    env_file = tmp_path / ".env"
    env_file.write_text(
        "AUTH_REDIRECT_URL=https://project-wl108.vercel.app/pages/login.html\n"
        "DATABASE_POOL_MODE=session\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(config, "_ENV_FILE", env_file)
    monkeypatch.delenv("AUTH_REDIRECT_URL", raising=False)
    monkeypatch.delenv("DATABASE_POOL_MODE", raising=False)

    settings = config.Settings()

    assert settings.auth_redirect_url == "https://project-wl108.vercel.app/pages/login.html"
    assert settings.database_pool_mode == "session"


def test_auth_redirect_url_rejects_non_https_remote_urls(tmp_path, monkeypatch):
    import pytest

    env_file = tmp_path / ".env"
    env_file.write_text("AUTH_REDIRECT_URL=http://example.edu/reset\n", encoding="utf-8")
    monkeypatch.setattr(config, "_ENV_FILE", env_file)
    monkeypatch.delenv("AUTH_REDIRECT_URL", raising=False)

    with pytest.raises(ValueError):
        config.Settings()
