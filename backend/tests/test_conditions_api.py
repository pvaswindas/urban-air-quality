"""API and integration tests for GET /api/v1/conditions using respx mocks."""

from collections.abc import Iterator

import httpx
import pytest
import respx
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings, get_settings
from app.main import app
from app.services.air_client import (
    OPEN_METEO_AQ_URL,
    OPENAQ_LOCATIONS_URL,
    clear_air_cache,
)
from app.services.weather_client import (
    OPEN_METEO_FORECAST_URL,
    OPEN_METEO_GEOCODE_URL,
    clear_weather_cache,
)


@pytest.fixture(autouse=True)
def _reset_caches_and_settings() -> Iterator[None]:
    """Clear TTL caches and restore dependency overrides around each test."""
    clear_air_cache()
    clear_weather_cache()
    yield
    app.dependency_overrides.clear()
    clear_air_cache()
    clear_weather_cache()


def _mock_open_meteo_aq_payload(pm25: float = 135.0) -> dict[str, object]:
    """Build a realistic Open-Meteo Air Quality JSON response."""
    return {
        "current": {
            "pm2_5": pm25,
            "pm10": 180.0,
            "nitrogen_dioxide": 45.0,
            "sulphur_dioxide": 12.0,
            "carbon_monoxide": 1500.0,  # 1.5 mg/m3 after conversion
            "ozone": 38.0,
        },
        "hourly": {
            "time": [
                "2026-11-26T08:00",
                "2026-11-26T09:00",
                "2026-11-26T14:00",
                "2026-11-26T15:00",
            ],
            "pm2_5": [190.0, 210.0, 80.0, 70.0],
        },
    }


def _mock_open_meteo_weather_payload(temp_c: float = 14.0) -> dict[str, object]:
    """Build a realistic Open-Meteo Weather JSON response."""
    return {
        "current": {
            "temperature_2m": temp_c,
            "apparent_temperature": temp_c - 2.0,
            "relative_humidity_2m": 68.0,
            "wind_speed_10m": 7.5,
            "weather_code": 2,
        },
        "hourly": {
            "time": [
                "2026-11-26T08:00",
                "2026-11-26T09:00",
                "2026-11-26T14:00",
                "2026-11-26T15:00",
            ],
            "temperature_2m": [11.0, 12.0, 20.0, 21.0],
        },
    }


@respx.mock
async def test_conditions_uses_openaq_when_key_present_and_healthy() -> None:
    """Verify OpenAQ v3 ground readings are used when OPENAQ_API_KEY is set."""
    app.dependency_overrides[get_settings] = lambda: Settings(
        openaq_api_key="test-openaq-key"
    )

    respx.get(OPENAQ_LOCATIONS_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "results": [
                    {
                        "id": 101,
                        "sensors": [
                            {
                                "id": 1001,
                                "parameter": {"name": "pm25", "units": "µg/m³"},
                            },
                            {
                                "id": 1002,
                                "parameter": {"name": "co", "units": "µg/m³"},
                            },
                        ],
                    }
                ]
            },
        )
    )
    respx.get(f"{OPENAQ_LOCATIONS_URL}/101/latest").mock(
        return_value=httpx.Response(
            200,
            json={
                "results": [
                    {"sensorsId": 1001, "value": 95.0},
                    {"sensorsId": 1002, "value": 2000.0},
                ]
            },
        )
    )
    respx.get(OPEN_METEO_AQ_URL).mock(
        return_value=httpx.Response(200, json=_mock_open_meteo_aq_payload())
    )
    respx.get(OPEN_METEO_FORECAST_URL).mock(
        return_value=httpx.Response(200, json=_mock_open_meteo_weather_payload(14.0))
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.get("/api/v1/conditions", params={"city": "Delhi"})

    assert response.status_code == 200
    data = response.json()
    assert data["location"]["name"] == "Delhi"
    assert data["is_fallback"] is False
    assert data["pollutants"]["pm2_5"] == 95.0
    assert data["pollutants"]["co_mg_m3"] == 2.0
    assert data["naqi"]["category"] == "Poor"
    assert data["safety"]["co_heating_warning"] is True
    assert "openaq_v3 (live_data)" in data["data_sources"]


@respx.mock
async def test_conditions_falls_back_to_open_meteo_on_openaq_error() -> None:
    """Verify 429/500 from OpenAQ v3 gracefully falls back to Open-Meteo AQ."""
    app.dependency_overrides[get_settings] = lambda: Settings(
        openaq_api_key="test-openaq-key"
    )

    respx.get(OPENAQ_LOCATIONS_URL).mock(return_value=httpx.Response(429))
    respx.get(OPEN_METEO_AQ_URL).mock(
        return_value=httpx.Response(200, json=_mock_open_meteo_aq_payload(pm25=120.0))
    )
    respx.get(OPEN_METEO_FORECAST_URL).mock(
        return_value=httpx.Response(200, json=_mock_open_meteo_weather_payload(22.0))
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.get(
            "/api/v1/conditions", params={"lat": 19.076, "lon": 72.8777}
        )

    assert response.status_code == 200
    data = response.json()
    assert data["is_fallback"] is True
    assert data["pollutants"]["pm2_5"] == 120.0
    assert data["pollutants"]["co_mg_m3"] == 1.5
    assert data["naqi"]["index"] == 300
    assert "open_meteo_air_quality (modelled_estimate)" in data["data_sources"]


@respx.mock
async def test_conditions_geocodes_unknown_indian_city_via_open_meteo() -> None:
    """Verify non-builtin cities use Open-Meteo Geocoding."""
    app.dependency_overrides[get_settings] = lambda: Settings(openaq_api_key="")

    respx.get(OPEN_METEO_GEOCODE_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "results": [
                    {
                        "name": "Patna",
                        "latitude": 25.5941,
                        "longitude": 85.1376,
                        "country": "India",
                        "admin1": "Bihar",
                    }
                ]
            },
        )
    )
    respx.get(OPEN_METEO_AQ_URL).mock(
        return_value=httpx.Response(200, json=_mock_open_meteo_aq_payload(pm25=60.0))
    )
    respx.get(OPEN_METEO_FORECAST_URL).mock(
        return_value=httpx.Response(200, json=_mock_open_meteo_weather_payload(18.0))
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.get("/api/v1/conditions", params={"city": "Patna"})

    assert response.status_code == 200
    assert response.json()["location"]["name"] == "Patna"
    assert response.json()["location"]["admin1"] == "Bihar"


@respx.mock
async def test_conditions_returns_404_for_ungeocodable_city() -> None:
    """Verify 404 JSON error envelope when a city cannot be geocoded."""
    respx.get(OPEN_METEO_GEOCODE_URL).mock(
        return_value=httpx.Response(200, json={"results": []})
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.get(
            "/api/v1/conditions", params={"city": "AtlantisUnknownCity"}
        )

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"


async def test_conditions_returns_422_for_missing_or_invalid_params() -> None:
    """Verify 422 JSON error envelope when location params are missing or invalid."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        missing_resp = await client.get("/api/v1/conditions")
        oob_resp = await client.get(
            "/api/v1/conditions", params={"lat": 95.0, "lon": 77.2}
        )

    assert missing_resp.status_code == 422
    assert missing_resp.json()["error"]["code"] == "validation_error"
    assert oob_resp.status_code == 422
    assert oob_resp.json()["error"]["code"] == "validation_error"
