"""OpenAQ v3 and Open-Meteo air quality client with 15-minute TTL caching."""

import logging
from dataclasses import dataclass, field

import httpx
from cachetools import LRUCache, TTLCache

from app.schemas.conditions import HourlyPm25Point, PollutantReadings
from app.services.http_retry import get_json_with_retry, read_bounded_json
from app.services.location import haversine_km

logger = logging.getLogger(__name__)

OPENAQ_LOCATIONS_URL = "https://api.openaq.org/v3/locations"
OPEN_METEO_AQ_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
HTTP_TIMEOUT_SECONDS = 10.0
SAFE_AIR_ERROR = (
    "Unable to refresh live air and weather right now. Please try again in a moment."
)

_air_cache: TTLCache[str, "AirQualityBundle"] = TTLCache(maxsize=128, ttl=900)
_stale_cache: LRUCache[str, "AirQualityBundle"] = LRUCache(maxsize=256)


class ExternalAirQualityError(Exception):
    """Raised when air quality lookups fail and no stale reading is available."""


@dataclass(frozen=True)
class AirQualityBundle:
    """Current pollutant readings, 24h/48h PM2.5 forecast, and provenance.

    Attributes:
        pollutants: Current pollutant concentrations in CPCB-compatible units.
        hourly_pm25: Next 24-hour hourly PM2.5 forecast points.
        is_fallback: True if modelled air quality was used for current readings.
        data_sources: Provenance labels describing data origins.
        sensor_distance_km: Haversine distance to matched OpenAQ station, if any.
        hourly_pm25_48h: Extended 48-hour hourly PM2.5 forecast points.
    """

    pollutants: PollutantReadings
    hourly_pm25: list[HourlyPm25Point]
    is_fallback: bool
    data_sources: list[str]
    sensor_distance_km: float | None = None
    hourly_pm25_48h: list[HourlyPm25Point] = field(default_factory=list)


def clear_air_cache() -> None:
    """Clear the primary and stale in-memory air quality caches."""
    _air_cache.clear()
    _stale_cache.clear()


def _parse_openaq_pollutants(
    sensors: list[dict[str, object]],
    latest_results: list[dict[str, object]],
) -> PollutantReadings | None:
    """Map OpenAQ v3 sensor metadata and latest values into PollutantReadings.

    Args:
        sensors: Sensor definitions from `/v3/locations`.
        latest_results: Latest measurement records from `/v3/locations/{id}/latest`.

    Returns:
        Populated PollutantReadings, or None if no supported pollutants exist.
    """
    sensor_map: dict[int, tuple[str, str]] = {}
    for sensor in sensors:
        raw_id = sensor.get("id")
        param = sensor.get("parameter")
        if isinstance(raw_id, int) and isinstance(param, dict):
            name = str(param.get("name", "")).lower()
            units = str(param.get("units", "")).lower()
            sensor_map[raw_id] = (name, units)

    values: dict[str, float] = {}
    for item in latest_results:
        sensor_id = item.get("sensorsId") or item.get("sensorId")
        raw_val = item.get("value")
        if not isinstance(sensor_id, int) or not isinstance(raw_val, (int, float)):
            continue
        if sensor_id not in sensor_map:
            continue
        param_name, units = sensor_map[sensor_id]
        val = float(raw_val)
        if val < 0:
            continue
        if param_name == "pm25":
            values["pm2_5"] = round(val, 2)
        elif param_name == "pm10":
            values["pm10"] = round(val, 2)
        elif param_name == "no2":
            values["no2"] = round(val, 2)
        elif param_name == "so2":
            values["so2"] = round(val, 2)
        elif param_name == "o3":
            values["o3"] = round(val, 2)
        elif param_name == "co":
            co_mg = val / 1000.0 if ("ug" in units or "µg" in units) else val
            values["co_mg_m3"] = round(co_mg, 3)

    if not values:
        return None
    return PollutantReadings(**values)


async def _fetch_openaq_current(
    lat: float,
    lon: float,
    api_key: str,
) -> tuple[PollutantReadings, float | None] | None:
    """Query OpenAQ v3 for the nearest active station within 25 km.

    Args:
        lat: Latitude in decimal degrees.
        lon: Longitude in decimal degrees.
        api_key: OpenAQ v3 API key.

    Returns:
        Tuple of (PollutantReadings, distance_km) if found, otherwise None.
    """
    if not api_key.strip():
        return None

    headers = {"X-API-Key": api_key.strip()}
    params: dict[str, str | int] = {
        "coordinates": f"{lat},{lon}",
        "radius": 25000,
        "limit": 5,
    }
    try:
        async with httpx.AsyncClient(timeout=HTTP_TIMEOUT_SECONDS) as client:
            loc_payload = await read_bounded_json(
                client,
                OPENAQ_LOCATIONS_URL,
                headers=headers,
                params=params,
            )

            results = loc_payload.get("results")
            if not isinstance(results, list) or not results:
                return None

            for station in results:
                station_id = station.get("id")
                sensors = station.get("sensors")
                if (
                    isinstance(station_id, bool)
                    or not isinstance(station_id, int)
                    or not isinstance(sensors, list)
                ):
                    continue

                latest_url = f"{OPENAQ_LOCATIONS_URL}/{station_id}/latest"
                latest_payload = await read_bounded_json(
                    client,
                    latest_url,
                    headers=headers,
                )
                latest_results = latest_payload.get("results")
                if not isinstance(latest_results, list) or not latest_results:
                    continue

                parsed = _parse_openaq_pollutants(sensors, latest_results)
                if parsed is not None:
                    distance_km: float | None = None
                    coords = station.get("coordinates")
                    if isinstance(coords, dict):
                        st_lat = coords.get("latitude")
                        st_lon = coords.get("longitude")
                        if isinstance(st_lat, (int, float)) and isinstance(
                            st_lon, (int, float)
                        ):
                            distance_km = haversine_km(
                                lat, lon, float(st_lat), float(st_lon)
                            )
                    return parsed, distance_km
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning(
            "OpenAQ v3 lookup failed for %.2f,%.2f (%s); falling back to Open-Meteo.",
            lat,
            lon,
            type(exc).__name__,
        )
    return None


async def _fetch_open_meteo_aq(
    lat: float,
    lon: float,
) -> tuple[PollutantReadings, list[HourlyPm25Point]]:
    """Fetch current and 24-hour hourly air quality from Open-Meteo.

    Args:
        lat: Latitude in decimal degrees.
        lon: Longitude in decimal degrees.

    Returns:
        Tuple of current PollutantReadings and 24-hour HourlyPm25Point list.

    Raises:
        ExternalAirQualityError: If Open-Meteo Air Quality fails.
    """
    params: dict[str, str | float | int] = {
        "latitude": lat,
        "longitude": lon,
        "current": (
            "pm2_5,pm10,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide,ozone"
        ),
        "hourly": "pm2_5",
        "forecast_hours": 48,
        "timezone": "auto",
    }
    try:
        payload = await get_json_with_retry(
            OPEN_METEO_AQ_URL,
            params=params,
            timeout=HTTP_TIMEOUT_SECONDS,
        )
    except (httpx.HTTPError, ValueError) as exc:
        logger.error(
            "Upstream AQ request failed for %.2f,%.2f: %s",
            lat,
            lon,
            type(exc).__name__,
        )
        raise ExternalAirQualityError(SAFE_AIR_ERROR) from exc

    current_raw = payload.get("current")
    current = current_raw if isinstance(current_raw, dict) else {}
    co_ug = current.get("carbon_monoxide")
    co_mg = round(float(co_ug) / 1000.0, 3) if isinstance(co_ug, (int, float)) else None

    def _round_opt(key: str) -> float | None:
        val = current.get(key)
        return round(float(val), 2) if isinstance(val, (int, float)) else None

    pollutants = PollutantReadings(
        pm2_5=_round_opt("pm2_5"),
        pm10=_round_opt("pm10"),
        no2=_round_opt("nitrogen_dioxide"),
        so2=_round_opt("sulphur_dioxide"),
        co_mg_m3=co_mg,
        o3=_round_opt("ozone"),
    )

    hourly_raw = payload.get("hourly")
    hourly = hourly_raw if isinstance(hourly_raw, dict) else {}
    times = hourly.get("time", [])
    pm25_series = hourly.get("pm2_5", [])
    hourly_points: list[HourlyPm25Point] = []
    if isinstance(times, list) and isinstance(pm25_series, list):
        for time_str, pm_val in zip(times, pm25_series, strict=False):
            if isinstance(pm_val, (int, float)):
                hourly_points.append(
                    HourlyPm25Point(time=str(time_str), pm2_5=round(float(pm_val), 2))
                )

    return pollutants, hourly_points


async def fetch_air_quality(
    lat: float,
    lon: float,
    openaq_api_key: str,
) -> AirQualityBundle:
    """Fetch air quality data with retry, TTL cache, and stale-cache fallback.

    Args:
        lat: Latitude in decimal degrees.
        lon: Longitude in decimal degrees.
        openaq_api_key: OpenAQ v3 API key (empty string triggers fallback).

    Returns:
        AirQualityBundle with current readings, 24h forecast, and provenance.

    Raises:
        ExternalAirQualityError: If upstream AQ fails and no stale cache exists.
    """
    cache_key = f"{lat:.2f},{lon:.2f}"
    cached = _air_cache.get(cache_key)
    if cached is not None:
        return cached

    openaq_match = await _fetch_openaq_current(lat, lon, openaq_api_key)
    try:
        meteo_readings, hourly_pm25_48h = await _fetch_open_meteo_aq(lat, lon)
    except ExternalAirQualityError:
        stale = _stale_cache.get(cache_key)
        if stale is not None:
            logger.warning(
                "Returning stale cached air quality for %s after upstream failure.",
                cache_key,
            )
            return stale
        raise

    hourly_pm25_24h = hourly_pm25_48h[:24]

    if openaq_match is not None:
        openaq_readings, sensor_distance_km = openaq_match
        bundle = AirQualityBundle(
            pollutants=openaq_readings,
            hourly_pm25=hourly_pm25_24h,
            is_fallback=False,
            data_sources=[
                "openaq_v3 (live_data)",
                "open_meteo_air_quality (modelled_estimate)",
            ],
            sensor_distance_km=sensor_distance_km,
            hourly_pm25_48h=hourly_pm25_48h,
        )
    else:
        bundle = AirQualityBundle(
            pollutants=meteo_readings,
            hourly_pm25=hourly_pm25_24h,
            is_fallback=True,
            data_sources=["open_meteo_air_quality (modelled_estimate)"],
            hourly_pm25_48h=hourly_pm25_48h,
        )

    _air_cache[cache_key] = bundle
    _stale_cache[cache_key] = bundle
    return bundle
