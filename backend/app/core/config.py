"""Application configuration loaded from environment variables."""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    """Runtime configuration for the VayuSaathi backend.

    Attributes:
        app_name: Service identifier reported in health checks.
        app_version: Semantic version of the backend service.
        app_env: Deployment environment name (for example, development or production).
        port: HTTP server listen port.
        gemini_api_key: Google AI Studio API key (optional for health checks).
        gemini_primary_model: Primary Gemini model identifier.
        gemini_fallback_model: Fallback Gemini model identifier on quota errors.
        openaq_api_key: OpenAQ v3 API key (optional for health checks).
        gcp_project_id: Google Cloud project ID for Firestore.
        firestore_enabled: Whether Firestore persistence is enabled.
        contact_email: Optional public support email exposed via /api/v1/auth/config.
    """

    model_config = SettingsConfigDict(
        env_file=str(REPO_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "vayusaathi"
    app_version: str = "0.1.0"
    app_env: str = "development"
    port: int = 8080
    gemini_api_key: str = ""
    gemini_primary_model: str = ""
    gemini_fallback_model: str = ""
    plan_use_llm: bool = False
    openaq_api_key: str = ""
    gcp_project_id: str = ""
    firestore_enabled: bool = False
    rate_limit_enabled: bool = True
    rate_limit_plan_per_min: int = 15
    rate_limit_assistant_per_min: int = 8
    rate_limit_default_per_min: int = 60
    firebase_web_api_key: str = ""
    firebase_auth_domain: str = ""
    firebase_project_id: str = ""
    firebase_app_id: str = ""
    contact_email: str = ""


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance.

    Returns:
        The loaded application settings.
    """
    return Settings()
