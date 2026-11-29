"""Forward place search, Nominatim reverse geocoding, and Haversine distance."""

import logging
import math

import httpx
from cachetools import TTLCache

from app.schemas.location import LocationCandidate, ReverseLocationResponse
from app.services.http_retry import get_json_with_retry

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


def _is_near_duplicate(
    candidate: LocationCandidate,
    existing: list[LocationCandidate],
) -> bool:
    """Return True if candidate matches an existing result in name and region."""
    cand_name = candidate.name.strip().lower()
    cand_admin1 = (candidate.admin1 or "").strip().lower()
    cand_country = candidate.country.strip().lower()

    for prev in existing:
        if prev.name.strip().lower() != cand_name:
            continue
        prev_admin1 = (prev.admin1 or "").strip().lower()
        prev_country = prev.country.strip().lower()
        if prev_admin1 == cand_admin1 and prev_country == cand_country:
            if haversine_km(candidate.lat, candidate.lon, prev.lat, prev.lon) < 25.0:
                return True
            if (candidate.area_name or "").strip().lower() == (
                prev.area_name or ""
            ).strip().lower():
                return True
    return False


def rank_geocode_results(
    raw_results: list[object],
    query: str,
) -> list[dict[str, object]]:
    """Sort raw geocoding items by population with exact/prefix name boost.

    Args:
        raw_results: Raw candidate objects returned by the geocoding endpoint.
        query: Cleaned search query string.

    Returns:
        Sorted list of valid dictionary candidates, highest relevance first.
    """
    query_lower = query.strip().lower()
    valid_items = [item for item in raw_results if isinstance(item, dict)]

    def _score(item: dict[str, object]) -> tuple[int, int, int, int]:
        name = str(item.get("name", "")).strip().lower()
        is_exact = 1 if name == query_lower else 0
        is_prefix = 1 if name.startswith(query_lower) else 0
        raw_pop = item.get("population")
        population = (
            int(raw_pop) if isinstance(raw_pop, (int, float)) and raw_pop > 0 else 0
        )
        boost = 25_000 if is_exact else (5_000 if is_prefix else 0)
        return (population + boost, is_exact, is_prefix, population)

    return sorted(valid_items, key=_score, reverse=True)


async def search_locations(
    query: str,
    limit: int = 6,
) -> list[LocationCandidate]:
    """Search places via Open-Meteo Geocoding API with 1-hour TTL cache.

    Args:
        query: Search query string (minimum 2 characters).
        limit: Maximum number of candidates to return (1-10).

    Returns:
        Deduplicated list of LocationCandidate matches.
    """
    cleaned = query.strip()
    if len(cleaned) < 2:
        return []

    bounded_limit = max(1, min(10, limit))
    cache_key = f"{cleaned.lower()}:{bounded_limit}"
    cached = _search_cache.get(cache_key)
    if cached is not None:
        return cached

    params: dict[str, str | int] = {
        "name": cleaned,
        "count": max(bounded_limit * 3, 15),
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
        logger.warning("Forward location search failed: %s", type(exc).__name__)
        return []

    raw_results = payload.get("results")
    if not isinstance(raw_results, list):
        return []

    ranked_results = rank_geocode_results(raw_results, cleaned)
    candidates: list[LocationCandidate] = []
    for item in ranked_results:
        raw_lat = item.get("latitude")
        raw_lon = item.get("longitude")
        if not isinstance(raw_lat, (int, float)) or not isinstance(
            raw_lon, (int, float)
        ):
            continue
        raw_name = str(item.get("name", cleaned)).strip() or cleaned
        area = item.get("admin2") or item.get("admin3")
        raw_admin1 = item.get("admin1")
        raw_country = item.get("country")
        candidate = LocationCandidate(
            name=raw_name,
            area_name=str(area).strip() if area else None,
            admin1=str(raw_admin1).strip() if raw_admin1 else None,
            country=str(raw_country).strip() if raw_country else "Unknown",
            lat=float(raw_lat),
            lon=float(raw_lon),
        )
        if _is_near_duplicate(candidate, candidates):
            continue
        candidates.append(candidate)
        if len(candidates) >= bounded_limit:
            break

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
