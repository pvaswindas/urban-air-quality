"""Concurrent multi-place day timeline and travel detection service."""

import asyncio
import re

from app.schemas.account import (
    PlaceTimelineStop,
    SavedPlace,
    TimelineResponse,
    TravelAlert,
)
from app.schemas.conditions import (
    ConditionsResponse,
    HourlyPm25Point,
    PollutantReadings,
)
from app.services.conditions_service import build_conditions
from app.services.location import haversine_km
from app.services.naqi import calculate_naqi
from app.services.verdict import format_12h_time

_MAX_TIMELINE_PLACES = 6
_TRAVEL_THRESHOLD_KM = 30.0
_ISO_HOUR_RE = re.compile(r"T(\d{2}):")
_HHMM_HOUR_RE = re.compile(r"^(\d{2}):(\d{2})$")


def _parse_minutes(hhmm: str | None) -> int | None:
    """Convert HH:MM string into minutes since midnight for sorting."""
    if hhmm is None:
        return None
    match = _HHMM_HOUR_RE.match(hhmm.strip())
    if match is None:
        return None
    return int(match.group(1)) * 60 + int(match.group(2))


def _hour_in_window(hour: int, start_hour: int, end_hour: int) -> bool:
    """Return True if hour falls within [start_hour, end_hour] (supports wrap)."""
    if start_hour <= end_hour:
        return start_hour <= hour <= end_hour
    return hour >= start_hour or hour <= end_hour


def _filter_hourly_points(
    points: list[HourlyPm25Point],
    start_hhmm: str,
    end_hhmm: str,
) -> list[HourlyPm25Point]:
    """Filter 24-hour forecast points matching a place's typical visiting hours."""
    start_match = _HHMM_HOUR_RE.match(start_hhmm.strip())
    end_match = _HHMM_HOUR_RE.match(end_hhmm.strip())
    if start_match is None or end_match is None:
        return []
    start_hour = int(start_match.group(1))
    end_hour = int(end_match.group(1))

    matched: list[HourlyPm25Point] = []
    for pt in points:
        hour_match = _ISO_HOUR_RE.search(pt.time)
        if hour_match is None:
            continue
        hour = int(hour_match.group(1))
        if _hour_in_window(hour, start_hour, end_hour):
            matched.append(pt)
    return matched


def _stop_guidance(naqi: int, temp_c: float, category: str) -> str:
    """Build concise 1-line guidance for a timeline stop."""
    if naqi > 300:
        return f"Severe air ({category}); wear a fitted N95 and stay indoors."
    if naqi > 200:
        return "Wear an N95/FFP2 outdoors and keep indoor air filtered."
    if naqi > 100:
        if temp_c <= 12.0:
            return "Chilly with moderate haze; wear a warm layer and N95 in traffic."
        return "Sensitive groups should limit outdoor exertion or wear an N95."
    if temp_c <= 10.0:
        return "Air is cleaner, but layer warmly for cold conditions."
    return "Comfortable air quality for your usual routine."


def _build_stop(place: SavedPlace, cond: ConditionsResponse) -> PlaceTimelineStop:
    """Convert a SavedPlace and its ConditionsResponse into a PlaceTimelineStop."""
    stop_naqi = cond.naqi.index
    stop_category = cond.naqi.category
    stop_pm25 = round(cond.pollutants.pm2_5 or 0.0, 1)
    stop_temp = round(cond.weather.temp_c, 1)
    time_window = "Now"

    if place.typical_start and place.typical_end:
        time_window = (
            f"{format_12h_time(place.typical_start)} – "
            f"{format_12h_time(place.typical_end)}"
        )
        matched = _filter_hourly_points(
            cond.hourly_window.hourly_pm25_24h,
            place.typical_start,
            place.typical_end,
        )
        if matched:
            avg_pm25 = round(sum(pt.pm2_5 for pt in matched) / len(matched), 1)
            temps = [pt.temp_c for pt in matched if pt.temp_c is not None]
            if temps:
                stop_temp = round(sum(temps) / len(temps), 1)
            naqi_res = calculate_naqi(PollutantReadings(pm2_5=avg_pm25))
            stop_naqi = naqi_res.index
            stop_category = naqi_res.category
            stop_pm25 = avg_pm25

    mask_needed = stop_naqi > 150
    return PlaceTimelineStop(
        place_id=place.id,
        label=place.label,
        category=place.category,
        city=place.city,
        time_window=time_window,
        naqi=stop_naqi,
        naqi_category=stop_category,
        pm2_5=stop_pm25,
        temp_c=stop_temp,
        mask_needed=mask_needed,
        guidance=_stop_guidance(stop_naqi, stop_temp, stop_category),
    )


def _build_travel_summary(
    *,
    home_label: str,
    home_city: str,
    home_naqi: int,
    current_naqi: int,
    distance_km: float,
) -> str:
    """Format a plain-English travel air-quality comparison against Home."""
    dist_str = f"{round(distance_km):,} km"
    diff = current_naqi - home_naqi
    if diff >= 50:
        comparison = f"air quality here is significantly worse than {home_city}."
    elif diff >= 15:
        comparison = f"air quality here is worse than {home_city}."
    elif diff <= -50:
        comparison = f"air quality here is much cleaner than {home_city}."
    elif diff <= -15:
        comparison = f"air quality here is cleaner than {home_city}."
    else:
        comparison = f"air quality here is similar to {home_city}."
    return f"You're {dist_str} from {home_label} — {comparison}"


async def build_place_timeline(
    *,
    saved_places: list[SavedPlace],
    openaq_api_key: str,
    current_lat: float | None = None,
    current_lon: float | None = None,
    current_naqi: int | None = None,
) -> TimelineResponse:
    """Evaluate up to 6 saved places concurrently and detect away-from-home travel.

    Args:
        saved_places: Actor's saved places list.
        openaq_api_key: OpenAQ v3 API key.
        current_lat: Optional live GPS latitude for travel comparison.
        current_lon: Optional live GPS longitude for travel comparison.
        current_naqi: Optional active NAQI at the user's live location.

    Returns:
        TimelineResponse with chronologically ordered stops and optional TravelAlert.
    """
    places = saved_places[:_MAX_TIMELINE_PLACES]
    if not places:
        return TimelineResponse(stops=[], travel_alert=None)

    results = await asyncio.gather(
        *(
            build_conditions(
                city=None,
                lat=place.lat,
                lon=place.lon,
                openaq_api_key=openaq_api_key,
            )
            for place in places
        ),
        return_exceptions=True,
    )

    conditions_by_id: dict[str, ConditionsResponse] = {}
    stops_with_sort: list[tuple[int, int, PlaceTimelineStop]] = []

    for idx, (place, result) in enumerate(zip(places, results, strict=True)):
        if isinstance(result, BaseException):
            continue
        conditions_by_id[place.id] = result
        stop = _build_stop(place, result)
        start_mins = _parse_minutes(place.typical_start)
        sort_bucket = 0 if start_mins is not None else 1
        sort_key = start_mins if start_mins is not None else idx
        stops_with_sort.append((sort_bucket, sort_key, stop))

    stops_with_sort.sort(key=lambda item: (item[0], item[1]))
    ordered_stops = [item[2] for item in stops_with_sort]

    travel_alert: TravelAlert | None = None
    home_place = next(
        (p for p in saved_places if p.category == "home"),
        next((p for p in saved_places if p.is_default), None),
    )
    if home_place is not None and current_lat is not None and current_lon is not None:
        distance_km = haversine_km(
            current_lat,
            current_lon,
            home_place.lat,
            home_place.lon,
        )
        if distance_km > _TRAVEL_THRESHOLD_KM:
            home_cond = conditions_by_id.get(home_place.id)
            if home_cond is None:
                try:
                    home_cond = await build_conditions(
                        city=None,
                        lat=home_place.lat,
                        lon=home_place.lon,
                        openaq_api_key=openaq_api_key,
                    )
                except Exception:
                    home_cond = None
            if home_cond is not None:
                home_naqi = home_cond.naqi.index
                active_naqi = current_naqi if current_naqi is not None else home_naqi
                travel_alert = TravelAlert(
                    away_from_home=True,
                    home_label=home_place.label,
                    home_city=home_place.city,
                    home_naqi=home_naqi,
                    current_naqi=active_naqi,
                    distance_km=distance_km,
                    summary=_build_travel_summary(
                        home_label=home_place.label,
                        home_city=home_place.city,
                        home_naqi=home_naqi,
                        current_naqi=active_naqi,
                        distance_km=distance_km,
                    ),
                )

    return TimelineResponse(stops=ordered_stops, travel_alert=travel_alert)
