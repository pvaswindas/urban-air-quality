"""OpenAQ v3 bounding-box proxy with 0.5-degree grid snapping and TTL caching."""

import asyncio
import logging
import math
from dataclasses import dataclass

import httpx
from cachetools import TTLCache

from app.schemas.conditions import PollutantReadings
from app.schemas.map import MapStation, MapStationBand, MapStationsResponse
from app.services.air_client import OPENAQ_LOCATIONS_URL
from app.services.http_retry import read_bounded_json
from app.services.location import haversine_km
from app.services.naqi import calculate_naqi

logger = logging.getLogger(__name__)

MAP_CACHE_TTL_SECONDS = 2700  # 45 minutes (within 30-60 min window)
MAP_HTTP_TIMEOUT_SECONDS = 8.0
MAX_OPENAQ_STATIONS_TO_QUERY = 15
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


_map_cache: TTLCache[str, list[_RawMapStation]] = TTLCache(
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
    """Return distance-sorted CPCB NAQI ground stations within a grid-cached bbox.

    Args:
        min_lat: Southern viewport bound.
        min_lon: Western viewport bound.
        max_lat: Northern viewport bound.
        max_lon: Eastern viewport bound.
        api_key: OpenAQ v3 API key from environment settings.
        center_lat: Optional reference latitude for distance sorting.
        center_lon: Optional reference longitude for distance sorting.

    Returns:
        MapStationsResponse with stations, cache flag, and graceful degradation info.
    """
    ref_lat = center_lat if center_lat is not None else (min_lat + max_lat) / 2.0
    ref_lon = center_lon if center_lon is not None else (min_lon + max_lon) / 2.0

    snap_min_lat, snap_min_lon, snap_max_lat, snap_max_lon, grid_key = (
        snap_bbox_to_grid(min_lat, min_lon, max_lat, max_lon)
    )

    cached_raw = _map_cache.get(grid_key)
    from_cache = cached_raw is not None

    if cached_raw is None:
        if not api_key.strip():
            return MapStationsResponse(
                stations=[],
                degraded=True,
                notice=DEGRADED_NOTICE,
                cached=False,
                grid_key=grid_key,
            )

        headers = {"X-API-Key": api_key.strip()}
        params: dict[str, str | int] = {
            "bbox": f"{snap_min_lon},{snap_min_lat},{snap_max_lon},{snap_max_lat}",
            "limit": 25,
        }
        try:
            async with httpx.AsyncClient(timeout=MAP_HTTP_TIMEOUT_SECONDS) as client:
                loc_payload = await read_bounded_json(
                    client,
                    OPENAQ_LOCATIONS_URL,
                    headers=headers,
                    params=params,
                )
                results = loc_payload.get("results")
                if not isinstance(results, list) or not results:
                    _map_cache[grid_key] = []
                    return MapStationsResponse(
                        stations=[],
                        degraded=True,
                        notice=DEGRADED_NOTICE,
                        cached=False,
                        grid_key=grid_key,
                    )

                # Bound fan-out to the stations closest to grid midpoint.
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
                    if isinstance(s_lat, (int, float)) and isinstance(
                        s_lon, (int, float)
                    ):
                        return haversine_km(
                            mid_lat, mid_lon, float(s_lat), float(s_lon)
                        )
                    return 1e9

                ranked = sorted(
                    (st for st in results if isinstance(st, dict)),
                    key=_station_dist,
                )[:MAX_OPENAQ_STATIONS_TO_QUERY]

                sem = asyncio.Semaphore(6)
                tasks = [
                    _fetch_single_station_latest(client, sem, headers, st)
                    for st in ranked
                ]
                gathered = await asyncio.gather(*tasks, return_exceptions=True)

            raw_stations: list[_RawMapStation] = []
            for item in gathered:
                if isinstance(item, _RawMapStation):
                    raw_stations.append(item)
                elif (
                    isinstance(item, httpx.HTTPStatusError)
                    and item.response.status_code == 429
                ):
                    logger.warning(
                        "OpenAQ v3 429 during station latest fetch for grid %s.",
                        grid_key,
                    )
                    return MapStationsResponse(
                        stations=[],
                        degraded=True,
                        notice=DEGRADED_NOTICE,
                        cached=False,
                        grid_key=grid_key,
                    )

            _map_cache[grid_key] = raw_stations
            cached_raw = raw_stations
        except (httpx.HTTPError, ValueError) as exc:
            logger.warning(
                "OpenAQ v3 bbox query failed for grid %s (%s); degraded fallback.",
                grid_key,
                type(exc).__name__,
            )
            return MapStationsResponse(
                stations=[],
                degraded=True,
                notice=DEGRADED_NOTICE,
                cached=False,
                grid_key=grid_key,
            )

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
            for st in cached_raw
        ),
        key=lambda item: item.distance_km,
    )

    if not sorted_stations:
        return MapStationsResponse(
            stations=[],
            degraded=True,
            notice=DEGRADED_NOTICE,
            cached=from_cache,
            grid_key=grid_key,
        )

    return MapStationsResponse(
        stations=sorted_stations,
        degraded=False,
        notice=None,
        cached=from_cache,
        grid_key=grid_key,
    )
