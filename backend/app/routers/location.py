"""HTTP router for forward place search and reverse geocoding."""

from typing import Annotated

from fastapi import APIRouter, Query

from app.schemas.location import LocationCandidate, ReverseLocationResponse
from app.services.location import reverse_geocode, search_locations

router = APIRouter(tags=["locations"])


@router.get("/locations/search", response_model=list[LocationCandidate])
async def get_location_search(
    q: Annotated[
        str,
        Query(min_length=2, max_length=100, description="Place query"),
    ],
    limit: Annotated[int, Query(ge=1, le=10)] = 6,
) -> list[LocationCandidate]:
    """Search cities and neighborhoods asynchronously.

    Args:
        q: Place search query string (at least 2 characters).
        limit: Maximum number of results (1-10).

    Returns:
        List of matching LocationCandidate records.
    """
    return await search_locations(q, limit=limit)


@router.get("/locations/reverse", response_model=ReverseLocationResponse)
async def get_location_reverse(
    lat: Annotated[float, Query(ge=-90.0, le=90.0, description="Latitude")],
    lon: Annotated[float, Query(ge=-180.0, le=180.0, description="Longitude")],
) -> ReverseLocationResponse:
    """Reverse geocode GPS coordinates to neighborhood and city metadata.

    Args:
        lat: Latitude in decimal degrees.
        lon: Longitude in decimal degrees.

    Returns:
        ReverseLocationResponse with area_name, city, admin1, and country.
    """
    return await reverse_geocode(lat, lon)
