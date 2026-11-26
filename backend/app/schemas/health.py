"""Pydantic schemas for service health check responses."""

from typing import Literal

from pydantic import BaseModel


class HealthResponse(BaseModel):
    """Response payload returned by the health check endpoint.

    Attributes:
        status: Overall service health state.
        service: Service identifier.
        version: Deployed backend version.
        environment: Active deployment environment name.
        timestamp: UTC ISO-8601 timestamp when the response was generated.
    """

    status: str
    service: str
    version: str
    environment: str
    timestamp: str


class HealthzResponse(BaseModel):
    """Readiness payload returned by GET /healthz without external calls.

    Attributes:
        status: Service readiness status ('ok').
        firestore_enabled: Whether Firestore persistence is enabled.
        storage_backend: Configured memory backend ('firestore' or 'in_memory').
        gemini_configured: True when GEMINI_API_KEY is non-empty.
        openaq_configured: True when OPENAQ_API_KEY is non-empty.
    """

    status: str
    firestore_enabled: bool
    storage_backend: Literal["firestore", "in_memory"]
    gemini_configured: bool
    openaq_configured: bool
