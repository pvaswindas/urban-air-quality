"""Pydantic schemas for service health check responses."""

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
