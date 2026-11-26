"""HTTP router for current air quality, weather, and safety conditions."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.core.config import Settings, get_settings
from app.schemas.conditions import ConditionsResponse
from app.services.air_client import ExternalAirQualityError
from app.services.conditions_service import InvalidLocationError, build_conditions
from app.services.weather_client import ExternalWeatherError, LocationNotFoundError

router = APIRouter(tags=["conditions"])


@router.get("/conditions", response_model=ConditionsResponse)
async def get_conditions(
    settings: Annotated[Settings, Depends(get_settings)],
    city: Annotated[str | None, Query(description="Indian or global city name")] = None,
    lat: Annotated[float | None, Query(description="Latitude (-90 to 90)")] = None,
    lon: Annotated[float | None, Query(description="Longitude (-180 to 180)")] = None,
) -> ConditionsResponse:
    """Return current NAQI, weather, 24h windows, and deterministic safety flags.

    Args:
        settings: Application settings injected via dependency.
        city: Optional city name to geocode.
        lat: Optional latitude in decimal degrees.
        lon: Optional longitude in decimal degrees.

    Returns:
        ConditionsResponse with location, pollutants, NAQI, weather, windows,
        safety flags, and data provenance.

    Raises:
        HTTPException: 422 for missing/invalid location parameters, 404 if city
            cannot be geocoded, or 502 if upstream environmental APIs fail.
    """
    try:
        return await build_conditions(
            city=city,
            lat=lat,
            lon=lon,
            openaq_api_key=settings.openaq_api_key,
        )
    except LocationNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except InvalidLocationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc
    except (ExternalAirQualityError, ExternalWeatherError) as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc
