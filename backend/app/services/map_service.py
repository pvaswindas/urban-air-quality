"""OpenAQ v3 bounding-box proxy with 0.5-degree grid snapping and TTL caching."""

import asyncio
import logging
import math
from dataclasses import dataclass

import httpx
from cachetools import TTLCache

from app.schemas.conditions import PollutantReadings
from app.schemas.map import (
    MapHeatmapPoint,
    MapStation,
    MapStationBand,
    MapStationsResponse,
)
from app.services.air_client import OPEN_METEO_AQ_URL, OPENAQ_LOCATIONS_URL
from app.services.http_retry import read_bounded_json
from app.services.location import haversine_km
from app.services.naqi import calculate_naqi

logger = logging.getLogger(__name__)

MAP_CACHE_TTL_SECONDS = 2700  # 45 minutes (within 30-60 min window)
MAP_HTTP_TIMEOUT_SECONDS = 5.0
MAX_OPENAQ_STATIONS_TO_QUERY = 8
HEATMAP_GRID_DIM = 4
DEGRADED_NOTICE = "Modelled regional estimate · No ground sensor in view"


@dataclass(frozen=True)
class _RawMapStation:
    """Intermediate OpenAQ station record independent of caller center coordinates."""

    id: int
    name: str
    lat: float
    lon: float
    pm2_5: float | None
    pm10: float | None
    naqi: int
    category: MapStationBand


@dataclass(frozen=True)
class _MapGridCacheEntry:
    """Cached grid-snapped OpenAQ stations + Open-Meteo 4x4 heatmap points."""

    stations: list[_RawMapStation]
    heatmap_points: list[MapHeatmapPoint]


_map_cache: TTLCache[str, _MapGridCacheEntry] = TTLCache(
    maxsize=256,
    ttl=MAP_CACHE_TTL_SECONDS,
)


def clear_map_cache() -> None:
    """Clear the in-memory grid-snapped map stations cache."""
    _map_cache.clear()


def snap_bbox_to_grid(
    min_lat: float,
    min_lon: float,
    max_lat: float,
    max_lon: float,
) -> tuple[float, float, float, float, str]:
    """Snap bounds outward to 0.5-degree (~55 km) grid cells and return cache key.

    Args:
        min_lat: Southern latitude bound.
        min_lon: Western longitude bound.
        max_lat: Northern latitude bound.
        max_lon: Eastern longitude bound.

    Returns:
        Tuple of (snap_min_lat, snap_min_lon, snap_max_lat, snap_max_lon, grid_key).
    """
    snap_min_lat = max(-90.0, math.floor(min_lat * 2.0) / 2.0)
    snap_min_lon = max(-180.0, math.floor(min_lon * 2.0) / 2.0)
    snap_max_lat = min(90.0, math.ceil(max_lat * 2.0) / 2.0)
    snap_max_lon = min(180.0, math.ceil(max_lon * 2.0) / 2.0)
    grid_key = (
        f"{snap_min_lat:.1f}:{snap_min_lon:.1f}:{snap_max_lat:.1f}:{snap_max_lon:.1f}"
    )
    return snap_min_lat, snap_min_lon, snap_max_lat, snap_max_lon, grid_key


def _normalize_cpcb_band(raw_category: str) -> MapStationBand:
    """Map naqi.py category names cleanly to the 6 official display labels."""
    if raw_category == "Moderately Polluted":
        return "Moderate"
    if raw_category in {
        "Good",
        "Satisfactory",
        "Moderate",
        "Poor",
        "Very Poor",
        "Severe",
    }:
        return raw_category  # type: ignore[return-value]
    return "Severe"


def _extract_pm_values(
    sensors: list[dict[str, object]],
    latest_results: list[dict[str, object]],
) -> tuple[float | None, float | None]:
    """Extract latest PM2.5 and PM10 readings from OpenAQ v3 latest measurements."""
    sensor_param_by_id: dict[int, str] = {}
    for sensor in sensors:
        raw_id = sensor.get("id")
        param = sensor.get("parameter")
        if isinstance(raw_id, int) and isinstance(param, dict):
            sensor_param_by_id[raw_id] = str(param.get("name", "")).lower()

    pm2_5: float | None = None
    pm10: float | None = None
    for item in latest_results:
        sensor_id = item.get("sensorsId") or item.get("sensorId")
        raw_val = item.get("value")
        if not isinstance(sensor_id, int) or not isinstance(raw_val, (int, float)):
            continue
        val = float(raw_val)
        if val < 0:
            continue
        param_name = sensor_param_by_id.get(sensor_id)
        if param_name == "pm25" and pm2_5 is None:
            pm2_5 = round(val, 2)
        elif param_name == "pm10" and pm10 is None:
            pm10 = round(val, 2)
    return pm2_5, pm10


async def _fetch_single_station_latest(
    client: httpx.AsyncClient,
    sem: asyncio.Semaphore,
    headers: dict[str, str],
    station: dict[str, object],
) -> _RawMapStation | None:
    """Fetch latest measurements for one OpenAQ location and compute CPCB NAQI."""
    station_id = station.get("id")
    sensors = station.get("sensors")
    coords = station.get("coordinates")
    if (
        isinstance(station_id, bool)
        or not isinstance(station_id, int)
        or not isinstance(sensors, list)
        or not isinstance(coords, dict)
    ):
        return None

    raw_lat = coords.get("latitude")
    raw_lon = coords.get("longitude")
    if not isinstance(raw_lat, (int, float)) or not isinstance(raw_lon, (int, float)):
        return None

    name_raw = station.get("name") or station.get("locality") or f"Station {station_id}"
    station_name = str(name_raw).strip() or f"Station {station_id}"

    async with sem:
        latest_url = f"{OPENAQ_LOCATIONS_URL}/{station_id}/latest"
        latest_payload = await read_bounded_json(
            client,
            latest_url,
            headers=headers,
        )

    latest_results = latest_payload.get("results")
    if not isinstance(latest_results, list) or not latest_results:
        return None

    pm2_5, pm10 = _extract_pm_values(sensors, latest_results)
    if pm2_5 is None and pm10 is None:
        return None

    naqi_result = calculate_naqi(PollutantReadings(pm2_5=pm2_5, pm10=pm10))
    return _RawMapStation(
        id=station_id,
        name=station_name,
        lat=float(raw_lat),
        lon=float(raw_lon),
        pm2_5=pm2_5,
        pm10=pm10,
        naqi=naqi_result.index,
        category=_normalize_cpcb_band(naqi_result.category),
    )


def _build_heatmap_grid_coords(
    min_lat: float,
    min_lon: float,
    max_lat: float,
    max_lon: float,
    grid_dim: int = HEATMAP_GRID_DIM,
) -> list[tuple[float, float]]:
    """Build an evenly spaced grid_dim x grid_dim coordinate list inside bounds."""
    lat_span = max(0.05, max_lat - min_lat)
    lon_span = max(0.05, max_lon - min_lon)
    coords: list[tuple[float, float]] = []
    for row in range(grid_dim):
        lat = round(min_lat + ((row + 0.5) / grid_dim) * lat_span, 4)
        for col in range(grid_dim):
            lon = round(min_lon + ((col + 0.5) / grid_dim) * lon_span, 4)
            coords.append((lat, lon))
    return coords


async def _fetch_open_meteo_heatmap(
    client: httpx.AsyncClient,
    min_lat: float,
    min_lon: float,
    max_lat: float,
    max_lon: float,
) -> list[MapHeatmapPoint]:
    """Fetch a 4x4 PM2.5 heatmap grid via one single Open-Meteo Air Quality request."""
    grid_coords = _build_heatmap_grid_coords(min_lat, min_lon, max_lat, max_lon)
    lat_param = ",".join(str(lat) for lat, _ in grid_coords)
    lon_param = ",".join(str(lon) for _, lon in grid_coords)
    try:
        resp = await client.get(
            OPEN_METEO_AQ_URL,
            params={
                "latitude": lat_param,
                "longitude": lon_param,
                "current": "pm2_5",
            },
        )
        resp.raise_for_status()
        payload = resp.json()
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning(
            "Open-Meteo heatmap batch query failed (%s); omitting heatmap.",
            type(exc).__name__,
        )
        return []

    records = payload if isinstance(payload, list) else [payload]
    points: list[MapHeatmapPoint] = []
    for idx, item in enumerate(records):
        if not isinstance(item, dict) or idx >= len(grid_coords):
            continue
        current = item.get("current")
        if not isinstance(current, dict):
            continue
        raw_pm25 = current.get("pm2_5")
        if not isinstance(raw_pm25, (int, float)) or raw_pm25 < 0:
            continue
        pm25_val = round(float(raw_pm25), 2)
        naqi_res = calculate_naqi(PollutantReadings(pm2_5=pm25_val))
        fallback_lat, fallback_lon = grid_coords[idx]
        raw_lat = item.get("latitude")
        raw_lon = item.get("longitude")
        pt_lat = float(raw_lat) if isinstance(raw_lat, (int, float)) else fallback_lat
        pt_lon = float(raw_lon) if isinstance(raw_lon, (int, float)) else fallback_lon
        points.append(
            MapHeatmapPoint(
                lat=round(pt_lat, 4),
                lon=round(pt_lon, 4),
                pm25=pm25_val,
                naqi=naqi_res.index,
                category=_normalize_cpcb_band(naqi_res.category),
            )
        )
    return points


async def _fetch_openaq_stations(
    *,
    client: httpx.AsyncClient,
    api_key: str,
    snap_min_lat: float,
    snap_min_lon: float,
    snap_max_lat: float,
    snap_max_lon: float,
    grid_key: str,
) -> tuple[list[_RawMapStation], bool]:
    """Fetch bounded closest OpenAQ stations for a snapped bbox.

    Returns:
        Tuple of (raw_stations, rate_limited_or_failed).
    """
    if not api_key.strip():
        return [], True

    headers = {"X-API-Key": api_key.strip()}
    params: dict[str, str | int] = {
        "bbox": f"{snap_min_lon},{snap_min_lat},{snap_max_lon},{snap_max_lat}",
        "limit": 25,
    }
    try:
        loc_payload = await read_bounded_json(
            client,
            OPENAQ_LOCATIONS_URL,
            headers=headers,
            params=params,
        )
        results = loc_payload.get("results")
        if not isinstance(results, list) or not results:
            return [], False

        mid_lat = (snap_min_lat + snap_max_lat) / 2.0
        mid_lon = (snap_min_lon + snap_max_lon) / 2.0

        def _station_dist(st: object) -> float:
            if not isinstance(st, dict):
                return 1e9
            coords = st.get("coordinates")
            if not isinstance(coords, dict):
                return 1e9
            s_lat = coords.get("latitude")
            s_lon = coords.get("longitude")
            if isinstance(s_lat, (int, float)) and isinstance(s_lon, (int, float)):
                return haversine_km(mid_lat, mid_lon, float(s_lat), float(s_lon))
            return 1e9

        ranked = sorted(
            (st for st in results if isinstance(st, dict)),
            key=_station_dist,
        )[:MAX_OPENAQ_STATIONS_TO_QUERY]

        sem = asyncio.Semaphore(6)
        tasks = [
            _fetch_single_station_latest(client, sem, headers, st) for st in ranked
        ]
        gathered = await asyncio.gather(*tasks, return_exceptions=True)
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning(
            "OpenAQ v3 bbox query failed for grid %s (%s); degraded fallback.",
            grid_key,
            type(exc).__name__,
        )
        return [], True

    raw_stations: list[_RawMapStation] = []
    for item in gathered:
        if isinstance(item, _RawMapStation):
            raw_stations.append(item)
        elif (
            isinstance(item, httpx.HTTPStatusError) and item.response.status_code == 429
        ):
            logger.warning(
                "OpenAQ v3 429 during station latest fetch for grid %s.",
                grid_key,
            )
            return [], True

    return raw_stations, False


async def get_map_stations(
    *,
    min_lat: float,
    min_lon: float,
    max_lat: float,
    max_lon: float,
    api_key: str,
    center_lat: float | None = None,
    center_lon: float | None = None,
) -> MapStationsResponse:
    """Return distance-sorted CPCB NAQI ground stations and 4x4 heatmap grid.

    Args:
        min_lat: Southern viewport bound.
        min_lon: Western viewport bound.
        max_lat: Northern viewport bound.
        max_lon: Eastern viewport bound.
        api_key: OpenAQ v3 API key from environment settings.
        center_lat: Optional reference latitude for distance sorting.
        center_lon: Optional reference longitude for distance sorting.

    Returns:
        MapStationsResponse with stations, heatmap_points, cache flag, and notice.
    """
    ref_lat = center_lat if center_lat is not None else (min_lat + max_lat) / 2.0
    ref_lon = center_lon if center_lon is not None else (min_lon + max_lon) / 2.0

    snap_min_lat, snap_min_lon, snap_max_lat, snap_max_lon, grid_key = (
        snap_bbox_to_grid(min_lat, min_lon, max_lat, max_lon)
    )

    cached_entry = _map_cache.get(grid_key)
    from_cache = cached_entry is not None

    if cached_entry is None:
        async with httpx.AsyncClient(timeout=MAP_HTTP_TIMEOUT_SECONDS) as client:
            (raw_stations, openaq_failed), heatmap_points = await asyncio.gather(
                _fetch_openaq_stations(
                    client=client,
                    api_key=api_key,
                    snap_min_lat=snap_min_lat,
                    snap_min_lon=snap_min_lon,
                    snap_max_lat=snap_max_lat,
                    snap_max_lon=snap_max_lon,
                    grid_key=grid_key,
                ),
                _fetch_open_meteo_heatmap(
                    client,
                    snap_min_lat,
                    snap_min_lon,
                    snap_max_lat,
                    snap_max_lon,
                ),
            )
        cached_entry = _MapGridCacheEntry(
            stations=raw_stations,
            heatmap_points=heatmap_points,
        )
        if not openaq_failed or heatmap_points:
            _map_cache[grid_key] = cached_entry

    sorted_stations = sorted(
        (
            MapStation(
                id=st.id,
                name=st.name,
                lat=st.lat,
                lon=st.lon,
                pm2_5=st.pm2_5,
                pm10=st.pm10,
                naqi=st.naqi,
                category=st.category,
                distance_km=round(haversine_km(ref_lat, ref_lon, st.lat, st.lon), 1),
            )
            for st in cached_entry.stations
        ),
        key=lambda item: item.distance_km,
    )

    if not sorted_stations:
        return MapStationsResponse(
            stations=[],
            heatmap_points=cached_entry.heatmap_points,
            degraded=True,
            notice=DEGRADED_NOTICE,
            cached=from_cache,
            grid_key=grid_key,
        )

    return MapStationsResponse(
        stations=sorted_stations,
        heatmap_points=cached_entry.heatmap_points,
        degraded=False,
        notice=None,
        cached=from_cache,
        grid_key=grid_key,
    )
