"""Tests for forward search, reverse geocode, sensor distance, and Saved Places."""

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
from app.services.location import (
    NOMINATIM_REVERSE_URL,
    OPEN_METEO_GEOCODE_URL,
    clear_location_caches,
    haversine_km,
)
from app.services.memory_store import clear_memory_store_cache
from app.services.weather_client import OPEN_METEO_FORECAST_URL, clear_weather_cache


@pytest.fixture(autouse=True)
def _reset_location_and_store() -> Iterator[None]:
    """Reset caches, store, and settings around each test."""
    clear_location_caches()
    clear_air_cache()
    clear_weather_cache()
    clear_memory_store_cache()
    app.dependency_overrides[get_settings] = lambda: Settings(
        firestore_enabled=False,
        openaq_api_key="",
        gemini_api_key="",
    )
    yield
    app.dependency_overrides.clear()
    clear_location_caches()
    clear_air_cache()
    clear_weather_cache()
    clear_memory_store_cache()


def test_haversine_km_accuracy() -> None:
    """Verify Haversine distance calculation matches known great-circle distance."""
    # Connaught Place (28.6315, 77.2167) to India Gate (28.6129, 77.2295) ~ 2.4 km
    dist = haversine_km(28.6315, 77.2167, 28.6129, 77.2295)
    assert 2.2 <= dist <= 2.6


@respx.mock
async def test_location_forward_search_returns_candidates() -> None:
    """Verify GET /api/v1/locations/search maps Open-Meteo geocoding results."""
    respx.get(OPEN_METEO_GEOCODE_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "results": [
                    {
                        "name": "Indiranagar",
                        "admin2": "Bengaluru Urban",
                        "admin1": "Karnataka",
                        "country": "India",
                        "latitude": 12.9784,
                        "longitude": 77.6408,
                    }
                ]
            },
        )
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        resp = await client.get(
            "/api/v1/locations/search",
            params={"q": "Indiranagar", "limit": 5},
        )

    assert resp.status_code == 200
    data = resp.json()
    assert len(data) == 1
    assert data[0]["name"] == "Indiranagar"
    assert data[0]["area_name"] == "Bengaluru Urban"
    assert data[0]["admin1"] == "Karnataka"
    assert data[0]["lat"] == 12.9784


@respx.mock
async def test_location_forward_search_deduplicates_and_validates_min_length() -> None:
    """Verify /api/v1/locations/search rejects 1-char queries and deduplicates."""
    respx.get(OPEN_METEO_GEOCODE_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "results": [
                    {
                        "name": "Kochi",
                        "admin2": "Ernakulam",
                        "admin1": "Kerala",
                        "country": "India",
                        "latitude": 9.9312,
                        "longitude": 76.2673,
                    },
                    {
                        "name": "Kochi",
                        "admin2": "Ernakulam District",
                        "admin1": "Kerala",
                        "country": "India",
                        "latitude": 9.9399,
                        "longitude": 76.2602,
                    },
                    {
                        "name": "Kochi",
                        "admin1": "Kochi",
                        "country": "Japan",
                        "latitude": 33.5597,
                        "longitude": 133.5311,
                    },
                ]
            },
        )
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        short_resp = await client.get("/api/v1/locations/search", params={"q": "K"})
        assert short_resp.status_code == 422

        resp = await client.get(
            "/api/v1/locations/search",
            params={"q": "Kochi", "limit": 6},
        )

    assert resp.status_code == 200
    data = resp.json()
    assert len(data) == 2
    assert data[0]["name"] == "Kochi"
    assert data[0]["admin1"] == "Kerala"
    assert data[1]["country"] == "Japan"


@respx.mock
async def test_reverse_geocode_success_and_fallback_on_error() -> None:
    """Verify Nominatim reverse geocoding and clean fallback on HTTP error."""
    respx.get(NOMINATIM_REVERSE_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "address": {
                    "neighbourhood": "Hauz Khas",
                    "city": "New Delhi",
                    "state": "Delhi",
                    "country": "India",
                }
            },
        )
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        ok_resp = await client.get(
            "/api/v1/locations/reverse",
            params={"lat": 28.5494, "lon": 77.2001},
        )

    assert ok_resp.status_code == 200
    ok_data = ok_resp.json()
    assert ok_data["area_name"] == "Hauz Khas"
    assert ok_data["city"] == "New Delhi"

    clear_location_caches()
    respx.get(NOMINATIM_REVERSE_URL).mock(return_value=httpx.Response(503))

    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        fallback_resp = await client.get(
            "/api/v1/locations/reverse",
            params={"lat": 28.5494, "lon": 77.2001},
        )

    assert fallback_resp.status_code == 200
    assert fallback_resp.json()["city"] == "Current Location"
    assert fallback_resp.json()["area_name"] is None


@respx.mock
async def test_conditions_populates_sensor_distance_km_from_openaq() -> None:
    """Verify OpenAQ station coordinates populate location.sensor_distance_km."""
    app.dependency_overrides[get_settings] = lambda: Settings(
        openaq_api_key="test-openaq-key",
        firestore_enabled=False,
    )
    respx.get(OPENAQ_LOCATIONS_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "results": [
                    {
                        "id": 501,
                        "coordinates": {"latitude": 28.6129, "longitude": 77.2295},
                        "sensors": [
                            {"id": 1, "parameter": {"name": "pm25", "units": "µg/m³"}}
                        ],
                    }
                ]
            },
        )
    )
    respx.get(f"{OPENAQ_LOCATIONS_URL}/501/latest").mock(
        return_value=httpx.Response(
            200, json={"results": [{"sensorsId": 1, "value": 88}]}
        )
    )
    respx.get(OPEN_METEO_AQ_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "current": {"pm2_5": 88.0},
                "hourly": {"time": ["2026-11-27T08:00"], "pm2_5": [88.0]},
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

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        resp = await client.get(
            "/api/v1/conditions",
            params={"lat": 28.6315, "lon": 77.2167},
        )

    assert resp.status_code == 200
    loc = resp.json()["location"]
    assert loc["sensor_distance_km"] is not None
    assert 2.2 <= loc["sensor_distance_km"] <= 2.6


async def test_saved_places_crud_and_limits() -> None:
    """Verify Saved Places create, list, update, delete, 404, and max-10 limit."""
    headers = {"X-Guest-ID": "guest-places-1234567890123"}
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        create_resp = await client.post(
            "/api/v1/account/places",
            json={
                "label": "Home",
                "category": "home",
                "city": "Delhi",
                "area_name": "Hauz Khas",
                "lat": 28.5494,
                "lon": 77.2001,
            },
            headers=headers,
        )
        assert create_resp.status_code == 200
        places = create_resp.json()
        assert len(places) == 1
        place_id = places[0]["id"]

        list_resp = await client.get("/api/v1/account/places", headers=headers)
        assert list_resp.status_code == 200
        assert len(list_resp.json()) == 1

        update_resp = await client.put(
            f"/api/v1/account/places/{place_id}",
            json={
                "label": "Updated Home",
                "category": "home",
                "city": "New Delhi",
                "lat": 28.55,
                "lon": 77.20,
            },
            headers=headers,
        )
        assert update_resp.status_code == 200
        assert update_resp.json()[0]["label"] == "Updated Home"

        missing_put = await client.put(
            "/api/v1/account/places/nonexistent",
            json={
                "label": "Office",
                "category": "office",
                "city": "Delhi",
                "lat": 28.6,
                "lon": 77.2,
            },
            headers=headers,
        )
        assert missing_put.status_code == 404

        delete_resp = await client.delete(
            f"/api/v1/account/places/{place_id}",
            headers=headers,
        )
        assert delete_resp.status_code == 200
        assert delete_resp.json() == []

        missing_del = await client.delete(
            f"/api/v1/account/places/{place_id}",
            headers=headers,
        )
        assert missing_del.status_code == 404

        for idx in range(10):
            resp = await client.post(
                "/api/v1/account/places",
                json={
                    "label": f"Place {idx}",
                    "category": "custom",
                    "city": "Delhi",
                    "lat": 28.6,
                    "lon": 77.2,
                },
                headers=headers,
            )
            assert resp.status_code == 200

        overflow_resp = await client.post(
            "/api/v1/account/places",
            json={
                "label": "Place 11",
                "category": "custom",
                "city": "Delhi",
                "lat": 28.6,
                "lon": 77.2,
            },
            headers=headers,
        )
        assert overflow_resp.status_code == 422
