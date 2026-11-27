"""Geocoding and Open-Meteo weather client with 15-minute TTL caching."""

import logging
from dataclasses import dataclass

import httpx
from cachetools import TTLCache

from app.schemas.conditions import LocationInfo, WeatherSnapshot
from app.services.rules import COLD_ALERT_MODERATE_C

logger = logging.getLogger(__name__)

OPEN_METEO_GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search"
OPEN_METEO_FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
HTTP_TIMEOUT_SECONDS = 10.0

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


class LocationNotFoundError(Exception):
    """Raised when a city name cannot be resolved to coordinates."""


class ExternalWeatherError(Exception):
    """Raised when Open-Meteo weather data cannot be fetched."""


@dataclass(frozen=True)
class WeatherBundle:
    """Current weather snapshot paired with 24-hour hourly temperatures.

    Attributes:
        snapshot: Current meteorological conditions.
        hourly_temps: Mapping of ISO timestamp to forecast temperature (C).
    """

    snapshot: WeatherSnapshot
    hourly_temps: dict[str, float]


def clear_weather_cache() -> None:
    """Clear the in-memory weather TTL cache."""
    _weather_cache.clear()


async def resolve_city(city: str) -> LocationInfo:
    """Resolve a city name to coordinates using built-in cities or Open-Meteo.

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
        "count": 1,
        "language": "en",
        "format": "json",
    }
    try:
        async with httpx.AsyncClient(timeout=HTTP_TIMEOUT_SECONDS) as client:
            response = await client.get(OPEN_METEO_GEOCODE_URL, params=params)
            response.raise_for_status()
            payload = response.json()
    except httpx.HTTPError as exc:
        logger.warning("Open-Meteo geocoding failed for %s: %s", city, exc)
        raise LocationNotFoundError(f"Could not geocode city '{city}'.") from exc

    results = payload.get("results")
    if not isinstance(results, list) or not results:
        raise LocationNotFoundError(f"City '{city}' was not found.")

    first = results[0]
    return LocationInfo(
        name=str(first.get("name", city.strip())),
        lat=float(first["latitude"]),
        lon=float(first["longitude"]),
        country=str(first.get("country", "Unknown")),
        admin1=str(first["admin1"]) if first.get("admin1") else None,
    )


async def fetch_weather(lat: float, lon: float) -> WeatherBundle:
    """Fetch current and 24-hour hourly weather from Open-Meteo with TTL caching.

    Args:
        lat: Latitude in decimal degrees.
        lon: Longitude in decimal degrees.

    Returns:
        WeatherBundle containing current snapshot and hourly temperatures.

    Raises:
        ExternalWeatherError: If the Open-Meteo weather request fails.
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
            "relative_humidity_2m,wind_speed_10m,weather_code"
        ),
        "hourly": "temperature_2m",
        "forecast_hours": 48,
        "timezone": "auto",
    }
    try:
        async with httpx.AsyncClient(timeout=HTTP_TIMEOUT_SECONDS) as client:
            response = await client.get(OPEN_METEO_FORECAST_URL, params=params)
            response.raise_for_status()
            payload = response.json()
    except httpx.HTTPError as exc:
        logger.error("Open-Meteo weather request failed for %s: %s", cache_key, exc)
        raise ExternalWeatherError(
            "Unable to fetch weather forecast from Open-Meteo."
        ) from exc

    current = payload.get("current", {})
    temp_c = float(current.get("temperature_2m", 0.0))
    feels_like_c = float(current.get("apparent_temperature", temp_c))
    humidity_pct = float(current.get("relative_humidity_2m", 0.0))
    wind_kph = float(current.get("wind_speed_10m", 0.0))
    raw_code = current.get("weather_code")
    weather_code = int(raw_code) if raw_code is not None else None

    snapshot = WeatherSnapshot(
        temp_c=round(temp_c, 1),
        feels_like_c=round(feels_like_c, 1),
        humidity_pct=round(humidity_pct, 1),
        wind_kph=round(wind_kph, 1),
        is_cold_wave=feels_like_c <= COLD_ALERT_MODERATE_C,
        weather_code=weather_code,
    )

    hourly = payload.get("hourly", {})
    times = hourly.get("time", [])
    temps = hourly.get("temperature_2m", [])
    hourly_temps: dict[str, float] = {}
    for time_str, temp_val in zip(times, temps, strict=False):
        if temp_val is not None:
            hourly_temps[str(time_str)] = float(temp_val)

    bundle = WeatherBundle(snapshot=snapshot, hourly_temps=hourly_temps)
    _weather_cache[cache_key] = bundle
    return bundle
