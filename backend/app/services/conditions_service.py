"""Shared orchestration service for building ConditionsResponse."""

from datetime import UTC, datetime

from app.schemas.conditions import (
    ConditionsResponse,
    HourlyPm25Point,
    LocationInfo,
)
from app.services.air_client import fetch_air_quality
from app.services.naqi import calculate_naqi
from app.services.rules import (
    compute_hourly_windows,
    compute_tomorrow_outlook,
    evaluate_safety_flags,
)
from app.services.weather_client import (
    fetch_weather,
    find_nearest_builtin_city,
    resolve_city,
)


class InvalidLocationError(ValueError):
    """Raised when location query parameters are missing or out of range."""


async def build_conditions(
    *,
    city: str | None,
    lat: float | None,
    lon: float | None,
    openaq_api_key: str,
) -> ConditionsResponse:
    """Resolve location and assemble NAQI, weather, and safety conditions.

    Args:
        city: Optional city name to geocode.
        lat: Optional latitude (-90 to 90).
        lon: Optional longitude (-180 to 180).
        openaq_api_key: OpenAQ v3 API key (empty triggers Open-Meteo fallback).

    Returns:
        Populated ConditionsResponse.

    Raises:
        InvalidLocationError: If location inputs are missing or out of range.
        LocationNotFoundError: If city geocoding fails.
        ExternalAirQualityError: If air quality ingestion fails.
        ExternalWeatherError: If weather ingestion fails.
    """
    if city is not None and city.strip():
        location = await resolve_city(city)
    elif lat is not None and lon is not None:
        if not (-90.0 <= lat <= 90.0) or not (-180.0 <= lon <= 180.0):
            raise InvalidLocationError(
                "Coordinates out of range: lat must be [-90, 90] and lon [-180, 180]."
            )
        location = find_nearest_builtin_city(lat, lon) or LocationInfo(
            name=f"{lat:.2f}, {lon:.2f}",
            lat=lat,
            lon=lon,
            country="Unknown",
        )
    else:
        raise InvalidLocationError(
            "Provide either 'city' or both 'lat' and 'lon' query parameters."
        )

    air_bundle = await fetch_air_quality(
        location.lat,
        location.lon,
        openaq_api_key,
    )
    weather_bundle = await fetch_weather(location.lat, location.lon)
    naqi_result = calculate_naqi(air_bundle.pollutants)

    enriched_hourly = [
        HourlyPm25Point(
            time=pt.time,
            pm2_5=pt.pm2_5,
            temp_c=weather_bundle.hourly_temps.get(pt.time),
            wind_kph=weather_bundle.hourly_winds.get(pt.time),
        )
        for pt in air_bundle.hourly_pm25
    ]
    enriched_48h = [
        HourlyPm25Point(
            time=pt.time,
            pm2_5=pt.pm2_5,
            temp_c=weather_bundle.hourly_temps.get(pt.time),
            wind_kph=weather_bundle.hourly_winds.get(pt.time),
        )
        for pt in (air_bundle.hourly_pm25_48h or air_bundle.hourly_pm25)
    ]
    hourly_window = compute_hourly_windows(enriched_hourly)
    tomorrow_outlook = compute_tomorrow_outlook(enriched_48h, naqi_result.index)
    safety = evaluate_safety_flags(
        naqi_index=naqi_result.index,
        current_pm25=air_bundle.pollutants.pm2_5,
        temp_c=weather_bundle.snapshot.temp_c,
        feels_like_c=weather_bundle.snapshot.feels_like_c,
        hourly_window=hourly_window,
    )

    data_sources = [*air_bundle.data_sources, "open_meteo_weather"]
    enriched_location = location.model_copy(
        update={"sensor_distance_km": air_bundle.sensor_distance_km}
    )

    return ConditionsResponse(
        location=enriched_location,
        pollutants=air_bundle.pollutants,
        naqi=naqi_result,
        weather=weather_bundle.snapshot,
        hourly_window=hourly_window,
        tomorrow_outlook=tomorrow_outlook,
        safety=safety,
        data_sources=data_sources,
        fetched_at=datetime.now(UTC).isoformat(),
        is_fallback=air_bundle.is_fallback,
    )
