"""HTTP router for current air quality, weather, and safety conditions."""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.core.config import Settings, get_settings
from app.schemas.conditions import (
    ConditionsResponse,
    HourlyPm25Point,
    LocationInfo,
)
from app.services.air_client import ExternalAirQualityError, fetch_air_quality
from app.services.naqi import calculate_naqi
from app.services.rules import compute_hourly_windows, evaluate_safety_flags
from app.services.weather_client import (
    ExternalWeatherError,
    LocationNotFoundError,
    fetch_weather,
    resolve_city,
)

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
    if city is not None and city.strip():
        try:
            location = await resolve_city(city)
        except LocationNotFoundError as exc:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=str(exc),
            ) from exc
    elif lat is not None and lon is not None:
        if not (-90.0 <= lat <= 90.0) or not (-180.0 <= lon <= 180.0):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=(
                    "Coordinates out of range: lat must be [-90, 90] and "
                    "lon [-180, 180]."
                ),
            )
        location = LocationInfo(
            name=f"{lat:.2f}, {lon:.2f}",
            lat=lat,
            lon=lon,
            country="Unknown",
        )
    else:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Provide either 'city' or both 'lat' and 'lon' query parameters.",
        )

    try:
        air_bundle = await fetch_air_quality(
            location.lat,
            location.lon,
            settings.openaq_api_key,
        )
        weather_bundle = await fetch_weather(location.lat, location.lon)
    except (ExternalAirQualityError, ExternalWeatherError) as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc

    naqi_result = calculate_naqi(air_bundle.pollutants)

    enriched_hourly = [
        HourlyPm25Point(
            time=pt.time,
            pm2_5=pt.pm2_5,
            temp_c=weather_bundle.hourly_temps.get(pt.time),
        )
        for pt in air_bundle.hourly_pm25
    ]
    hourly_window = compute_hourly_windows(enriched_hourly)
    safety = evaluate_safety_flags(
        naqi_index=naqi_result.index,
        current_pm25=air_bundle.pollutants.pm2_5,
        temp_c=weather_bundle.snapshot.temp_c,
        feels_like_c=weather_bundle.snapshot.feels_like_c,
        hourly_window=hourly_window,
    )

    data_sources = [*air_bundle.data_sources, "open_meteo_weather"]

    return ConditionsResponse(
        location=location,
        pollutants=air_bundle.pollutants,
        naqi=naqi_result,
        weather=weather_bundle.snapshot,
        hourly_window=hourly_window,
        safety=safety,
        data_sources=data_sources,
        fetched_at=datetime.now(UTC).isoformat(),
        is_fallback=air_bundle.is_fallback,
    )
