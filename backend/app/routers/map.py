"""HTTP router for cached ground air-quality map stations."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.core.config import Settings, get_settings
from app.schemas.map import MapStationsResponse
from app.services.map_service import get_map_stations

router = APIRouter(tags=["map"])


@router.get("/map/stations", response_model=MapStationsResponse)
async def fetch_map_stations(
    min_lat: Annotated[float, Query(ge=-90.0, le=90.0)],
    min_lon: Annotated[float, Query(ge=-180.0, le=180.0)],
    max_lat: Annotated[float, Query(ge=-90.0, le=90.0)],
    max_lon: Annotated[float, Query(ge=-180.0, le=180.0)],
    settings: Annotated[Settings, Depends(get_settings)],
    center_lat: Annotated[float | None, Query(ge=-90.0, le=90.0)] = None,
    center_lon: Annotated[float | None, Query(ge=-180.0, le=180.0)] = None,
) -> MapStationsResponse:
    """Return cached OpenAQ ground stations with CPCB NAQI inside the map bounds."""
    if min_lat >= max_lat or min_lon >= max_lon:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=(
                "Viewport bounds must satisfy min_lat < max_lat and min_lon < max_lon."
            ),
        )

    return await get_map_stations(
        min_lat=min_lat,
        min_lon=min_lon,
        max_lat=max_lat,
        max_lon=max_lon,
        api_key=settings.openaq_api_key,
        center_lat=center_lat,
        center_lon=center_lon,
    )
