"""Forward place search, Nominatim reverse geocoding, and Haversine distance."""

import logging
import math

import httpx
from cachetools import TTLCache

from app.schemas.location import LocationCandidate, ReverseLocationResponse

logger = logging.getLogger(__name__)

OPEN_METEO_GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search"
NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse"
HTTP_TIMEOUT_SECONDS = 10.0
EARTH_RADIUS_KM = 6371.0

_search_cache: TTLCache[str, list[LocationCandidate]] = TTLCache(
    maxsize=256,
    ttl=3600,
)
_reverse_cache: TTLCache[str, ReverseLocationResponse] = TTLCache(
    maxsize=256,
    ttl=86400,
)


def clear_location_caches() -> None:
    """Clear forward search and reverse geocoding TTL caches."""
    _search_cache.clear()
    _reverse_cache.clear()


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Compute great-circle Haversine distance between two coordinates in km.

    Args:
        lat1: First latitude in decimal degrees.
        lon1: First longitude in decimal degrees.
        lat2: Second latitude in decimal degrees.
        lon2: Second longitude in decimal degrees.

    Returns:
        Distance in kilometers rounded to 1 decimal place.
    """
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)

    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2.0) ** 2
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return round(EARTH_RADIUS_KM * c, 1)


async def search_locations(
    query: str,
    limit: int = 5,
) -> list[LocationCandidate]:
    """Search places via Open-Meteo Geocoding API with 1-hour TTL cache.

    Args:
        query: Search query string.
        limit: Maximum number of candidates to return (1-10).

    Returns:
        List of LocationCandidate matches.
    """
    cleaned = query.strip()
    if not cleaned:
        return []

    bounded_limit = max(1, min(10, limit))
    cache_key = f"{cleaned.lower()}:{bounded_limit}"
    cached = _search_cache.get(cache_key)
    if cached is not None:
        return cached

    params: dict[str, str | int] = {
        "name": cleaned,
        "count": bounded_limit,
        "language": "en",
        "format": "json",
    }
    try:
        async with httpx.AsyncClient(timeout=HTTP_TIMEOUT_SECONDS) as client:
            response = await client.get(OPEN_METEO_GEOCODE_URL, params=params)
            response.raise_for_status()
            payload = response.json()
    except httpx.HTTPError as exc:
        logger.warning("Forward location search failed: %s", type(exc).__name__)
        return []

    raw_results = payload.get("results")
    if not isinstance(raw_results, list):
        return []

    candidates: list[LocationCandidate] = []
    for item in raw_results:
        if not isinstance(item, dict):
            continue
        raw_lat = item.get("latitude")
        raw_lon = item.get("longitude")
        if not isinstance(raw_lat, (int, float)) or not isinstance(
            raw_lon, (int, float)
        ):
            continue
        area = item.get("admin2") or item.get("admin3")
        candidates.append(
            LocationCandidate(
                name=str(item.get("name", cleaned)),
                area_name=str(area) if area else None,
                admin1=str(item["admin1"]) if item.get("admin1") else None,
                country=str(item.get("country", "Unknown")),
                lat=float(raw_lat),
                lon=float(raw_lon),
            )
        )

    _search_cache[cache_key] = candidates
    return candidates


async def reverse_geocode(lat: float, lon: float) -> ReverseLocationResponse:
    """Reverse geocode GPS coordinates via Nominatim with 24-hour TTL cache.

    Args:
        lat: Latitude in decimal degrees.
        lon: Longitude in decimal degrees.

    Returns:
        ReverseLocationResponse with neighborhood and city, or a clean
        'Current Location' fallback when Nominatim is unreachable.
    """
    cache_key = f"{lat:.3f},{lon:.3f}"
    cached = _reverse_cache.get(cache_key)
    if cached is not None:
        return cached

    params: dict[str, str | float | int] = {
        "lat": lat,
        "lon": lon,
        "format": "jsonv2",
        "addressdetails": 1,
    }
    headers = {"User-Agent": "VayuSaathi/1.0"}

    try:
        async with httpx.AsyncClient(timeout=HTTP_TIMEOUT_SECONDS) as client:
            response = await client.get(
                NOMINATIM_REVERSE_URL,
                params=params,
                headers=headers,
            )
            response.raise_for_status()
            payload = response.json()
    except httpx.HTTPError as exc:
        logger.warning("Nominatim reverse geocode failed (%s).", type(exc).__name__)
        return ReverseLocationResponse(
            area_name=None,
            city="Current Location",
            admin1=None,
            country="Unknown",
            lat=lat,
            lon=lon,
        )

    address = payload.get("address") if isinstance(payload, dict) else None
    if not isinstance(address, dict):
        return ReverseLocationResponse(
            area_name=None,
            city="Current Location",
            admin1=None,
            country="Unknown",
            lat=lat,
            lon=lon,
        )

    area_name: str | None = None
    for key in (
        "suburb",
        "neighbourhood",
        "quarter",
        "village",
        "town",
        "city_district",
        "hamlet",
    ):
        val = address.get(key)
        if isinstance(val, str) and val.strip():
            area_name = val.strip()
            break

    city = "Current Location"
    for key in ("city", "town", "village", "state_district", "county", "state"):
        val = address.get(key)
        if isinstance(val, str) and val.strip():
            city = val.strip()
            break

    raw_state = address.get("state")
    raw_country = address.get("country")

    result = ReverseLocationResponse(
        area_name=area_name,
        city=city,
        admin1=raw_state.strip() if isinstance(raw_state, str) else None,
        country=raw_country.strip() if isinstance(raw_country, str) else "Unknown",
        lat=lat,
        lon=lon,
    )
    _reverse_cache[cache_key] = result
    return result
