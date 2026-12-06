import json
from functools import lru_cache
from typing import Annotated
from urllib.parse import parse_qs, urlencode, urlparse, urlunparse

from pydantic import field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


def normalize_asyncpg_url(value: str) -> str:
    """Normalize PostgreSQL URLs for asyncpg (strip libpq-only query parameters)."""
    if not isinstance(value, str):
        return value

    url = value.strip()
    if not url:
        return url

    if url.startswith("postgres://"):
        url = "postgresql+asyncpg://" + url[len("postgres://") :]
    elif url.startswith("postgresql://"):
        url = "postgresql+asyncpg://" + url[len("postgresql://") :]

    if not url.startswith("postgresql+asyncpg://"):
        return url

    parsed = urlparse(url)
    if not parsed.query:
        return url

    query_params = parse_qs(parsed.query, keep_blank_values=True)
    query_params.pop("channel_binding", None)
    sslmode_vals = query_params.pop("sslmode", [])
    if "ssl" not in query_params and sslmode_vals:
        mode = sslmode_vals[0].lower()
        if mode in {"require", "verify-ca", "verify-full", "prefer"}:
            query_params["ssl"] = ["require"]

    new_query = urlencode(query_params, doseq=True)
    return urlunparse(parsed._replace(query=new_query))


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )

    APP_NAME: str = "DevSync API"
    APP_ENV: str = "development"
    APP_VERSION: str = "0.1.0"
    DEBUG: bool = True
    API_V1_PREFIX: str = "/api/v1"
    SECRET_KEY: str = "devsync-development-secret-key-change-in-production"

    BACKEND_CORS_ORIGINS: Annotated[list[str], NoDecode] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]

    DATABASE_URL: str = "postgresql+asyncpg://devsync:devsync_password@localhost:5432/devsync"
    DATABASE_URL_UNPOOLED: str = ""
    DB_ECHO: bool = False
    DB_POOL_SIZE: int = 10
    DB_MAX_OVERFLOW: int = 20

    REDIS_URL: str = "redis://localhost:6379/0"

    JWT_SECRET_KEY: str = "devsync-jwt-development-secret-change-in-production"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    GITHUB_CLIENT_ID: str = ""
    GITHUB_CLIENT_SECRET: str = ""
    GITHUB_OAUTH_REDIRECT_URI: str = "http://localhost:8000/api/v1/auth/github/callback"
    BACKEND_PUBLIC_URL: str = "http://localhost:8000"

    GEMINI_API_KEY: str = ""
    OPENAI_API_KEY: str = ""
    OPENAI_BASE_URL: str = ""
    AI_MODEL: str = "gemini-2.5-flash"

    FRONTEND_URL: str = "http://localhost:3000"

    @field_validator("DATABASE_URL", "DATABASE_URL_UNPOOLED", mode="before")
    @classmethod
    def normalize_database_url(cls, value: str) -> str:
        """Ensure PostgreSQL URLs use the asyncpg driver and compatible SSL params."""
        return normalize_asyncpg_url(value)

    @field_validator("BACKEND_CORS_ORIGINS", mode="before")
    @classmethod
    def parse_cors_origins(cls, value: str | list[str]) -> list[str]:
        """Support JSON arrays or comma-separated CORS origin strings."""
        if isinstance(value, str):
            stripped = value.strip()
            if not stripped:
                return []
            if stripped.startswith("["):
                parsed = json.loads(stripped)
                return [str(item).strip() for item in parsed]
            return [origin.strip() for origin in stripped.split(",") if origin.strip()]
        return value


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()


settings = get_settings()
