"""Tests for rate limiting, X-Request-ID, security headers, and /healthz."""

from collections.abc import Iterator

import httpx
import pytest
import respx
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings, get_settings
from app.core.rate_limit import reset_rate_limiter
from app.main import app
from app.services.air_client import OPEN_METEO_AQ_URL, clear_air_cache
from app.services.weather_client import OPEN_METEO_FORECAST_URL, clear_weather_cache


@pytest.fixture(autouse=True)
def _reset_overrides_and_caches() -> Iterator[None]:
    """Ensure clean settings, caches, and rate limiter around each test."""
    reset_rate_limiter()
    clear_air_cache()
    clear_weather_cache()
    yield
    app.dependency_overrides.clear()
    reset_rate_limiter()
    clear_air_cache()
    clear_weather_cache()


@respx.mock
async def test_rate_limit_enforced_with_retry_after_and_error_envelope() -> None:
    """Verify exceeding per-IP limit returns 429, Retry-After, and error envelope."""
    app.dependency_overrides[get_settings] = lambda: Settings(
        rate_limit_enabled=True,
        rate_limit_plan_per_min=2,
        rate_limit_default_per_min=60,
        openaq_api_key="",
        gemini_api_key="",
    )

    respx.get(OPEN_METEO_AQ_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "current": {"pm2_5": 80.0},
                "hourly": {"time": ["2026-11-27T08:00"], "pm2_5": [80.0]},
            },
        )
    )
    respx.get(OPEN_METEO_FORECAST_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "current": {
                    "temperature_2m": 20.0,
                    "apparent_temperature": 20.0,
                    "relative_humidity_2m": 50.0,
                    "wind_speed_10m": 8.0,
                },
                "hourly": {"time": ["2026-11-27T08:00"], "temperature_2m": [20.0]},
            },
        )
    )

    headers = {"X-Forwarded-For": "203.0.113.10, 10.0.0.1"}
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        first = await client.post(
            "/api/v1/plan", json={"city": "Delhi"}, headers=headers
        )
        second = await client.post(
            "/api/v1/plan", json={"city": "Delhi"}, headers=headers
        )
        limited = await client.post(
            "/api/v1/plan", json={"city": "Delhi"}, headers=headers
        )

    assert first.status_code == 200
    assert second.status_code == 200
    assert limited.status_code == 429
    assert int(limited.headers["Retry-After"]) >= 1
    payload = limited.json()
    assert payload["error"]["code"] == "rate_limited"
    assert isinstance(payload["error"]["message"], str)


async def test_request_id_echo_generation_and_security_headers() -> None:
    """Verify X-Request-ID echo/generation and baseline security headers."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        generated_resp = await client.get("/api/v1/health")
        echoed_resp = await client.get(
            "/api/v1/health",
            headers={"X-Request-ID": "req-abc-123"},
        )

    assert generated_resp.status_code == 200
    assert len(generated_resp.headers["X-Request-ID"]) >= 16
    assert echoed_resp.headers["X-Request-ID"] == "req-abc-123"

    for resp in (generated_resp, echoed_resp):
        assert resp.headers["X-Content-Type-Options"] == "nosniff"
        assert resp.headers["X-Frame-Options"] == "DENY"
        assert resp.headers["Referrer-Policy"] == "strict-origin-when-cross-origin"


async def test_healthz_readiness_payload_never_leaks_secrets() -> None:
    """Verify /healthz reports readiness booleans without exposing secret values."""
    app.dependency_overrides[get_settings] = lambda: Settings(
        firestore_enabled=False,
        gemini_api_key="super-secret-gemini-key",
        openaq_api_key="",
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.get("/healthz")

    assert response.status_code == 200
    data = response.json()
    assert data == {
        "status": "ok",
        "firestore_enabled": False,
        "storage_backend": "in_memory",
        "gemini_configured": True,
        "openaq_configured": False,
    }
    assert "super-secret-gemini-key" not in response.text
