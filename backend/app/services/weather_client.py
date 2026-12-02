"""Geocoding and Open-Meteo weather client with 15-minute TTL caching."""

import logging
import re
from dataclasses import dataclass, field

import httpx
from cachetools import LRUCache, TTLCache

from app.schemas.conditions import LocationInfo, WeatherSnapshot
from app.services.http_retry import get_json_with_retry
from app.services.location import haversine_km, rank_geocode_results
from app.services.rules import COLD_ALERT_MODERATE_C

logger = logging.getLogger(__name__)

OPEN_METEO_GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search"
OPEN_METEO_FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
HTTP_TIMEOUT_SECONDS = 10.0
SAFE_WEATHER_ERROR = (
    "Unable to refresh live air and weather right now. Please try again in a moment."
)

_BUILTIN_CITIES: dict[str, LocationInfo] = {
    "delhi": LocationInfo(
        name="Delhi",
        lat=28.6139,
        lon=77.2090,
        country="India",
        admin1="Delhi",
    ),
    "mumbai": LocationInfo(
        name="Mumbai",
        lat=19.0760,
        lon=72.8777,
        country="India",
        admin1="Maharashtra",
    ),
    "bengaluru": LocationInfo(
        name="Bengaluru",
        lat=12.9716,
        lon=77.5946,
        country="India",
        admin1="Karnataka",
    ),
    "bangalore": LocationInfo(
        name="Bengaluru",
        lat=12.9716,
        lon=77.5946,
        country="India",
        admin1="Karnataka",
    ),
    "kolkata": LocationInfo(
        name="Kolkata",
        lat=22.5726,
        lon=88.3639,
        country="India",
        admin1="West Bengal",
    ),
    "chennai": LocationInfo(
        name="Chennai",
        lat=13.0827,
        lon=80.2707,
        country="India",
        admin1="Tamil Nadu",
    ),
    "hyderabad": LocationInfo(
        name="Hyderabad",
        lat=17.3850,
        lon=78.4867,
        country="India",
        admin1="Telangana",
    ),
    "pune": LocationInfo(
        name="Pune",
        lat=18.5204,
        lon=73.8567,
        country="India",
        admin1="Maharashtra",
    ),
    "jaipur": LocationInfo(
        name="Jaipur",
        lat=26.9124,
        lon=75.7873,
        country="India",
        admin1="Rajasthan",
    ),
    "lucknow": LocationInfo(
        name="Lucknow",
        lat=26.8467,
        lon=80.9462,
        country="India",
        admin1="Uttar Pradesh",
    ),
    "kozhikode": LocationInfo(
        name="Kozhikode",
        lat=11.2588,
        lon=75.7804,
        country="India",
        admin1="Kerala",
    ),
    "calicut": LocationInfo(
        name="Kozhikode",
        lat=11.2588,
        lon=75.7804,
        country="India",
        admin1="Kerala",
    ),
    "shimla": LocationInfo(
        name="Shimla",
        lat=31.1048,
        lon=77.1734,
        country="India",
        admin1="Himachal Pradesh",
    ),
    "srinagar": LocationInfo(
        name="Srinagar",
        lat=34.0837,
        lon=74.7973,
        country="India",
        admin1="Jammu and Kashmir",
    ),
}

_weather_cache: TTLCache[str, "WeatherBundle"] = TTLCache(maxsize=128, ttl=900)
_stale_cache: LRUCache[str, "WeatherBundle"] = LRUCache(maxsize=256)


class LocationNotFoundError(Exception):
    """Raised when a city name cannot be resolved to coordinates."""


class ExternalWeatherError(Exception):
    """Raised when upstream weather data cannot be fetched."""


@dataclass(frozen=True)
class WeatherBundle:
    """Current weather snapshot paired with 24-hour hourly temperatures and winds.

    Attributes:
        snapshot: Current meteorological conditions.
        hourly_temps: Mapping of ISO timestamp to forecast temperature (C).
        hourly_winds: Mapping of ISO timestamp to forecast wind speed (km/h).
    """

    snapshot: WeatherSnapshot
    hourly_temps: dict[str, float]
    hourly_winds: dict[str, float] = field(default_factory=dict)


def clear_weather_cache() -> None:
    """Clear the primary and stale in-memory weather caches."""
    _weather_cache.clear()
    _stale_cache.clear()


def find_nearest_builtin_city(
    lat: float,
    lon: float,
    max_distance_km: float = 25.0,
) -> LocationInfo | None:
    """Return a built-in Indian city LocationInfo when coordinates fall nearby.

    Args:
        lat: Latitude in decimal degrees.
        lon: Longitude in decimal degrees.
        max_distance_km: Maximum Haversine radius in kilometers.

    Returns:
        Matched LocationInfo with exact requested lat/lon, or None if outside radius.
    """
    best_city: LocationInfo | None = None
    best_dist = max_distance_km + 1.0
    for candidate in _BUILTIN_CITIES.values():
        dist = haversine_km(lat, lon, candidate.lat, candidate.lon)
        if dist <= max_distance_km and dist < best_dist:
            best_dist = dist
            best_city = candidate
    if best_city is None:
        return None
    return best_city.model_copy(update={"lat": lat, "lon": lon})


async def resolve_city(city: str) -> LocationInfo:
    """Resolve a city name to coordinates using built-in cities or geocoding.

    Args:
        city: City name query string.

    Returns:
        Resolved LocationInfo.

    Raises:
        LocationNotFoundError: If the city cannot be geocoded.
    """
    normalized = city.strip().lower()
    if not normalized:
        raise LocationNotFoundError("City name cannot be empty.")

    if normalized in _BUILTIN_CITIES:
        return _BUILTIN_CITIES[normalized]

    params: dict[str, str | int] = {
        "name": city.strip(),
        "count": 10,
        "language": "en",
        "format": "json",
    }
    try:
        payload = await get_json_with_retry(
            OPEN_METEO_GEOCODE_URL,
            params=params,
            timeout=HTTP_TIMEOUT_SECONDS,
        )
    except (httpx.HTTPError, ValueError) as exc:
        safe_city = re.sub(r"[\r\n\x00-\x1f\x7f]+", " ", city).strip()[:80]
        logger.warning("Geocoding failed for %s: %s", safe_city, type(exc).__name__)
        raise LocationNotFoundError(
            f"Could not find location '{city}'. Try selecting a city from search."
        ) from exc

    results = payload.get("results")
    if not isinstance(results, list) or not results:
        raise LocationNotFoundError(f"City '{city}' was not found.")

    ranked = rank_geocode_results(results, city.strip())
    if not ranked:
        raise LocationNotFoundError(f"City '{city}' was not found.")
    first = ranked[0]
    return LocationInfo(
        name=str(first.get("name", city.strip())),
        lat=float(str(first["latitude"])),
        lon=float(str(first["longitude"])),
        country=str(first.get("country", "Unknown")),
        admin1=str(first["admin1"]) if first.get("admin1") else None,
    )


async def fetch_weather(lat: float, lon: float) -> WeatherBundle:
    """Fetch current and 48-hour hourly weather with retry, TTL, and stale cache.

    Args:
        lat: Latitude in decimal degrees.
        lon: Longitude in decimal degrees.

    Returns:
        WeatherBundle containing current snapshot and hourly temperatures.

    Raises:
        ExternalWeatherError: If upstream weather fails and no stale cache exists.
    """
    cache_key = f"{lat:.2f},{lon:.2f}"
    cached = _weather_cache.get(cache_key)
    if cached is not None:
        return cached

    params: dict[str, str | float | int] = {
        "latitude": lat,
        "longitude": lon,
        "current": (
            "temperature_2m,apparent_temperature,"
            "relative_humidity_2m,wind_speed_10m,wind_direction_10m,weather_code"
        ),
        "hourly": "temperature_2m,wind_speed_10m",
        "forecast_hours": 48,
        "timezone": "auto",
    }
    try:
        payload = await get_json_with_retry(
            OPEN_METEO_FORECAST_URL,
            params=params,
            timeout=HTTP_TIMEOUT_SECONDS,
        )
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning(
            "Weather upstream failed for %s (%s); checking stale cache.",
            cache_key,
            type(exc).__name__,
        )
        stale = _stale_cache.get(cache_key)
        if stale is not None:
            return stale
        raise ExternalWeatherError(SAFE_WEATHER_ERROR) from exc

    current_raw = payload.get("current")
    current = current_raw if isinstance(current_raw, dict) else {}
    temp_c = float(current.get("temperature_2m", 0.0))
    feels_like_c = float(current.get("apparent_temperature", temp_c))
    humidity_pct = float(current.get("relative_humidity_2m", 0.0))
    wind_kph = float(current.get("wind_speed_10m", 0.0))
    raw_dir = current.get("wind_direction_10m")
    wind_direction_deg = round(float(raw_dir), 1) if raw_dir is not None else None
    raw_code = current.get("weather_code")
    weather_code = int(raw_code) if raw_code is not None else None

    snapshot = WeatherSnapshot(
        temp_c=round(temp_c, 1),
        feels_like_c=round(feels_like_c, 1),
        humidity_pct=round(humidity_pct, 1),
        wind_kph=round(wind_kph, 1),
        wind_direction_deg=wind_direction_deg,
        is_cold_wave=feels_like_c <= COLD_ALERT_MODERATE_C,
        weather_code=weather_code,
    )

    hourly_raw = payload.get("hourly")
    hourly = hourly_raw if isinstance(hourly_raw, dict) else {}
    times = hourly.get("time", [])
    temps = hourly.get("temperature_2m", [])
    winds = hourly.get("wind_speed_10m", [])
    hourly_temps: dict[str, float] = {}
    hourly_winds: dict[str, float] = {}
    if isinstance(times, list) and isinstance(temps, list):
        for time_str, temp_val in zip(times, temps, strict=False):
            if temp_val is not None:
                hourly_temps[str(time_str)] = float(temp_val)
    if isinstance(times, list) and isinstance(winds, list):
        for time_str, wind_val in zip(times, winds, strict=False):
            if wind_val is not None:
                hourly_winds[str(time_str)] = round(float(wind_val), 1)

    bundle = WeatherBundle(
        snapshot=snapshot,
        hourly_temps=hourly_temps,
        hourly_winds=hourly_winds,
    )
    _weather_cache[cache_key] = bundle
    _stale_cache[cache_key] = bundle
    return bundle
