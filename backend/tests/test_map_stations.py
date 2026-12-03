"""Tests for GET /api/v1/map/stations caching, NAQI mapping, and fallbacks."""

from collections.abc import Iterator

import httpx
import pytest
import respx
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings, get_settings
from app.main import create_app
from app.services.air_client import OPEN_METEO_AQ_URL
from app.services.map_service import DEGRADED_NOTICE, clear_map_cache, snap_bbox_to_grid


@pytest.fixture(autouse=True)
def _reset_map_cache_and_settings() -> Iterator[None]:
    """Reset the map cache between tests."""
    clear_map_cache()
    yield
    clear_map_cache()


def _test_settings() -> Settings:
    return Settings(
        openaq_api_key="test-openaq-key",
        rate_limit_enabled=False,
    )


def test_snap_bbox_to_half_degree_grid() -> None:
    """Verify min bounds floor and max bounds ceil cleanly to 0.5-degree cells."""
    s_min_lat, s_min_lon, s_max_lat, s_max_lon, key = snap_bbox_to_grid(
        18.42, 73.71, 18.68, 73.96
    )
    assert s_min_lat == 18.0
    assert s_min_lon == 73.5
    assert s_max_lat == 19.0
    assert s_max_lon == 74.0
    assert key == "18.0:73.5:19.0:74.0"


@pytest.mark.asyncio
async def test_map_stations_grid_cache_hit_and_cpcb_naqi_mapping(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify OpenAQ bbox converts to CPCB NAQI and pans hit the 0.5-degree cache."""
    call_urls: list[str] = []

    async def fake_read_bounded_json(
        client: httpx.AsyncClient,
        url: str,
        *,
        params: object = None,
        headers: object = None,
    ) -> dict[str, object]:
        del client, params, headers
        call_urls.append(url)
        if url.endswith("/v3/locations"):
            return {
                "results": [
                    {
                        "id": 101,
                        "name": "Shivajinagar",
                        "coordinates": {"latitude": 18.53, "longitude": 73.85},
                        "sensors": [
                            {"id": 1, "parameter": {"name": "pm25", "units": "µg/m³"}},
                            {"id": 2, "parameter": {"name": "pm10", "units": "µg/m³"}},
                        ],
                    },
                    {
                        "id": 102,
                        "name": "Bhosari",
                        "coordinates": {"latitude": 18.63, "longitude": 73.85},
                        "sensors": [
                            {"id": 3, "parameter": {"name": "pm25", "units": "µg/m³"}},
                        ],
                    },
                ]
            }
        if url.endswith("/101/latest"):
            return {
                "results": [
                    {"sensorsId": 1, "value": 75.0},  # PM2.5 75 -> NAQI ~151 (Moderate)
                    {"sensorsId": 2, "value": 110.0},
                ]
            }
        if url.endswith("/102/latest"):
            return {
                "results": [
                    {"sensorsId": 3, "value": 25.0},  # PM2.5 25 -> NAQI 42 (Good)
                ]
            }
        return {"results": []}

    monkeypatch.setattr(
        "app.services.map_service.read_bounded_json", fake_read_bounded_json
    )

    app = create_app()
    app.dependency_overrides[get_settings] = _test_settings

    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://testserver",
    ) as client:
        # First call misses cache and queries OpenAQ
        res1 = await client.get(
            "/api/v1/map/stations",
            params={
                "min_lat": 18.42,
                "min_lon": 73.71,
                "max_lat": 18.68,
                "max_lon": 73.96,
                "center_lat": 18.52,
                "center_lon": 73.85,
            },
        )
        assert res1.status_code == 200
        data1 = res1.json()
        assert data1["cached"] is False
        assert data1["degraded"] is False
        assert data1["grid_key"] == "18.0:73.5:19.0:74.0"
        assert len(data1["stations"]) == 2
        # Sorted closest to center (18.52, 73.85) -> Shivajinagar first
        assert data1["stations"][0]["name"] == "Shivajinagar"
        assert data1["stations"][0]["category"] == "Moderate"
        assert data1["stations"][0]["naqi"] == 150
        assert data1["stations"][1]["name"] == "Bhosari"
        assert data1["stations"][1]["category"] == "Good"
        assert data1["stations"][1]["naqi"] == 42

        initial_calls = len(call_urls)
        assert initial_calls == 3  # 1 bbox query + 2 latest queries

        # Slight pan inside same 0.5-degree grid cell -> pure cache hit (0 OpenAQ calls)
        res2 = await client.get(
            "/api/v1/map/stations",
            params={
                "min_lat": 18.12,
                "min_lon": 73.60,
                "max_lat": 18.90,
                "max_lon": 73.92,
                "center_lat": 18.63,
                "center_lon": 73.85,
            },
        )
        assert res2.status_code == 200
        data2 = res2.json()
        assert data2["cached"] is True
        assert data2["grid_key"] == "18.0:73.5:19.0:74.0"
        # Re-sorted by new center_lat=18.63 -> Bhosari is now closest!
        assert data2["stations"][0]["name"] == "Bhosari"
        assert len(call_urls) == initial_calls


@pytest.mark.asyncio
async def test_map_stations_graceful_429_and_empty_fallback(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify 429 and empty OpenAQ responses return HTTP 200 degraded payload."""

    async def fake_429_read(
        client: httpx.AsyncClient,
        url: str,
        *,
        params: object = None,
        headers: object = None,
    ) -> dict[str, object]:
        del client, params, headers
        req = httpx.Request("GET", url)
        resp = httpx.Response(status_code=429, request=req)
        raise httpx.HTTPStatusError("Too Many Requests", request=req, response=resp)

    monkeypatch.setattr("app.services.map_service.read_bounded_json", fake_429_read)

    app = create_app()
    app.dependency_overrides[get_settings] = _test_settings

    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://testserver",
    ) as client:
        res_429 = await client.get(
            "/api/v1/map/stations",
            params={"min_lat": 28.4, "min_lon": 77.0, "max_lat": 28.8, "max_lon": 77.4},
        )
        assert res_429.status_code == 200
        payload_429 = res_429.json()
        assert payload_429["stations"] == []
        assert payload_429["degraded"] is True
        assert payload_429["notice"] == DEGRADED_NOTICE

        async def fake_empty_read(
            client: httpx.AsyncClient,
            url: str,
            *,
            params: object = None,
            headers: object = None,
        ) -> dict[str, object]:
            del client, url, params, headers
            return {"results": []}

        monkeypatch.setattr(
            "app.services.map_service.read_bounded_json", fake_empty_read
        )

        res_empty = await client.get(
            "/api/v1/map/stations",
            params={"min_lat": 10.1, "min_lon": 76.1, "max_lat": 10.4, "max_lon": 76.4},
        )
        assert res_empty.status_code == 200
        payload_empty = res_empty.json()
        assert payload_empty["stations"] == []
        assert payload_empty["degraded"] is True
        assert payload_empty["notice"] == DEGRADED_NOTICE

        # Invalid inverted bounds still fail fast with 422
        res_invalid = await client.get(
            "/api/v1/map/stations",
            params={"min_lat": 19.0, "min_lon": 73.0, "max_lat": 18.0, "max_lon": 74.0},
        )
        assert res_invalid.status_code == 422


@pytest.mark.asyncio
@respx.mock
async def test_map_stations_open_meteo_heatmap_grid_and_openaq_fallback(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify single-call 4x4 Open-Meteo heatmap, CPCB mapping, and OpenAQ fallback."""

    async def fake_empty_openaq(
        client: httpx.AsyncClient,
        url: str,
        *,
        params: object = None,
        headers: object = None,
    ) -> dict[str, object]:
        del client, url, params, headers
        return {"results": []}

    monkeypatch.setattr("app.services.map_service.read_bounded_json", fake_empty_openaq)

    heatmap_calls: list[dict[str, str]] = []

    def _open_meteo_handler(request: httpx.Request) -> httpx.Response:
        lats = request.url.params.get("latitude", "").split(",")
        lons = request.url.params.get("longitude", "").split(",")
        heatmap_calls.append({"lats": str(len(lats)), "lons": str(len(lons))})
        items = [
            {
                "latitude": float(lat),
                "longitude": float(lon),
                "current": {"pm2_5": 25.0 if idx % 2 == 0 else 105.0},
            }
            for idx, (lat, lon) in enumerate(zip(lats, lons, strict=True))
        ]
        return httpx.Response(200, json=items)

    respx.get(OPEN_METEO_AQ_URL).mock(side_effect=_open_meteo_handler)

    app = create_app()
    app.dependency_overrides[get_settings] = lambda: Settings(
        openaq_api_key="",
        rate_limit_enabled=False,
    )

    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://testserver",
    ) as client:
        res1 = await client.get(
            "/api/v1/map/stations",
            params={
                "min_lat": 11.1,
                "min_lon": 75.6,
                "max_lat": 11.4,
                "max_lon": 75.9,
            },
        )
        assert res1.status_code == 200
        data1 = res1.json()
        assert data1["stations"] == []
        assert data1["degraded"] is True
        assert data1["notice"] == DEGRADED_NOTICE
        assert data1["cached"] is False
        assert len(heatmap_calls) == 1
        assert heatmap_calls[0] == {"lats": "16", "lons": "16"}
        assert len(data1["heatmap_points"]) == 16
        assert data1["heatmap_points"][0]["category"] == "Good"
        assert data1["heatmap_points"][0]["naqi"] == 42
        assert data1["heatmap_points"][1]["category"] == "Poor"
        assert data1["heatmap_points"][1]["naqi"] == 250

        # Second request in same 0.5-deg cell hits cache (still 1 Open-Meteo call)
        res2 = await client.get(
            "/api/v1/map/stations",
            params={
                "min_lat": 11.15,
                "min_lon": 75.65,
                "max_lat": 11.35,
                "max_lon": 75.85,
            },
        )
        assert res2.status_code == 200
        data2 = res2.json()
        assert data2["cached"] is True
        assert len(data2["heatmap_points"]) == 16
        assert len(heatmap_calls) == 1
