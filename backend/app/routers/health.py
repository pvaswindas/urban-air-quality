"""Health check HTTP router."""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.config import Settings, get_settings
from app.schemas.health import HealthResponse, HealthzResponse

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
async def get_health(
    settings: Annotated[Settings, Depends(get_settings)],
) -> HealthResponse:
    """Return current backend health status and runtime metadata.

    Args:
        settings: Application settings injected via dependency.

    Returns:
        A HealthResponse containing status, service, version, environment,
        and an ISO-8601 UTC timestamp.
    """
    return HealthResponse(
        status="ok",
        service=settings.app_name,
        version=settings.app_version,
        environment=settings.app_env,
        timestamp=datetime.now(UTC).isoformat(),
    )


async def get_healthz(
    settings: Annotated[Settings, Depends(get_settings)],
) -> HealthzResponse:
    """Return fast readiness metadata without making external network calls.

    Args:
        settings: Application settings injected via dependency.

    Returns:
        HealthzResponse indicating configured integrations without secrets.
    """
    return HealthzResponse(
        status="ok",
        firestore_enabled=settings.firestore_enabled,
        storage_backend="firestore" if settings.firestore_enabled else "in_memory",
        gemini_configured=bool(settings.gemini_api_key.strip()),
        openaq_configured=bool(settings.openaq_api_key.strip()),
    )
