"""Pydantic schemas for air quality, weather, and safety conditions."""

from typing import Literal

from pydantic import BaseModel, Field


class LocationInfo(BaseModel):
    """Resolved geographic location metadata.

    Attributes:
        name: Human-readable city or locality name.
        lat: Latitude in decimal degrees.
        lon: Longitude in decimal degrees.
        country: Country name.
        admin1: State or administrative region, if available.
        area_name: Optional neighborhood or sub-locality name.
        sensor_distance_km: Distance in km to the matched live sensor, if any.
    """

    name: str
    lat: float
    lon: float
    country: str = "India"
    admin1: str | None = None
    area_name: str | None = None
    sensor_distance_km: float | None = None


class PollutantReadings(BaseModel):
    """Ambient air pollutant concentrations in CPCB-compatible units.

    Attributes:
        pm2_5: Fine particulate matter (ug/m3).
        pm10: Coarse particulate matter (ug/m3).
        no2: Nitrogen dioxide (ug/m3).
        so2: Sulphur dioxide (ug/m3).
        co_mg_m3: Carbon monoxide (mg/m3).
        o3: Ground-level ozone (ug/m3).
    """

    pm2_5: float | None = None
    pm10: float | None = None
    no2: float | None = None
    so2: float | None = None
    co_mg_m3: float | None = None
    o3: float | None = None


class NaqiResult(BaseModel):
    """Indian National Air Quality Index (NAQI) calculation result.

    Attributes:
        index: Overall CPCB NAQI score (0-500).
        category: Official CPCB NAQI band name.
        dominant_pollutant: Pollutant with the highest sub-index.
        sub_indices: Individual sub-index scores per available pollutant.
        who_pm25_multiple: Ratio of PM2.5 to WHO 2021 24-hour guideline (15 ug/m3).
    """

    index: int = Field(ge=0, le=500)
    category: str
    dominant_pollutant: str
    sub_indices: dict[str, int]
    who_pm25_multiple: float | None = None


class WeatherSnapshot(BaseModel):
    """Current meteorological conditions relevant to winter health.

    Attributes:
        temp_c: Air temperature in degrees Celsius.
        feels_like_c: Apparent (feels-like) temperature in degrees Celsius.
        humidity_pct: Relative humidity percentage.
        wind_kph: Wind speed at 10 m in km/h.
        is_cold_wave: True when apparent temperature is at or below 10.0 C.
        weather_code: WMO weather interpretation code, if available.
    """

    temp_c: float
    feels_like_c: float
    humidity_pct: float
    wind_kph: float
    wind_direction_deg: float | None = None
    is_cold_wave: bool
    weather_code: int | None = None


class HourlyPm25Point(BaseModel):
    """Single hourly PM2.5 and temperature forecast point.

    Attributes:
        time: ISO-8601 local or UTC timestamp string.
        pm2_5: Forecast PM2.5 concentration in ug/m3.
        temp_c: Forecast air temperature in degrees Celsius, if available.
        wind_kph: Forecast wind speed in km/h, if available.
    """

    time: str
    pm2_5: float
    temp_c: float | None = None
    wind_kph: float | None = None


class TimeWindow(BaseModel):
    """Two-hour outdoor activity window summary.

    Attributes:
        start_time: Start timestamp of the 2-hour window.
        end_time: End timestamp of the 2-hour window.
        avg_pm25: Mean PM2.5 concentration across the window (ug/m3).
        avg_temp_c: Mean air temperature across the window, if available.
    """

    start_time: str
    end_time: str
    avg_pm25: float
    avg_temp_c: float | None = None


class HourlyWindow(BaseModel):
    """24-hour PM2.5 trend and optimal/worst human waking-hour outdoor windows.

    Attributes:
        best_outdoor_window: Cleanest 2-hour waking window (05:00-21:00).
        worst_smog_window: Highest-PM2.5 2-hour waking window (05:00-22:00).
        morning_window: Cleanest 2-hour morning window (05:00-10:00).
        afternoon_evening_window: Cleanest 2-hour afternoon/evening slot (15:00-20:30).
        ventilation_window_slot: Cleanest 2-hour daytime air-out slot (06:00-20:00).
        hourly_pm25_24h: Hourly PM2.5 forecast series for the next 24 hours.
    """

    best_outdoor_window: TimeWindow | None = None
    worst_smog_window: TimeWindow | None = None
    morning_window: TimeWindow | None = None
    afternoon_evening_window: TimeWindow | None = None
    ventilation_window_slot: TimeWindow | None = None
    hourly_pm25_24h: list[HourlyPm25Point]


class TomorrowOutlook(BaseModel):
    """Today vs. tomorrow air quality comparison from 48-hour forecast.

    Attributes:
        avg_naqi: Expected mean CPCB NAQI across tomorrow's 24-hour window.
        peak_naqi: Expected peak CPCB NAQI during tomorrow.
        peak_time: 12-hour formatted time of tomorrow's peak pollution.
        best_window: 12-hour formatted cleanest 2-hour window tomorrow.
        comparison: Relative air quality trend compared with today.
        summary: Plain-English one-sentence outlook comparing tomorrow vs. today.
    """

    avg_naqi: int = Field(ge=0, le=500)
    peak_naqi: int = Field(ge=0, le=500)
    peak_time: str
    best_window: str
    comparison: Literal["better", "similar", "worse"]
    summary: str


class SafetyFlags(BaseModel):
    """Deterministic, evidence-backed health and safety flags.

    Attributes:
        mask_tier: Recommended respiratory protection tier.
        cloth_mask_ineffective: Always True; cloth/surgical masks do not filter PM2.5.
        ventilation_window: Ventilation recommendation key or window summary.
        ventilation_guidance: Actionable indoor ventilation and filtration advice.
        cold_alert: Cold-exposure alert tier (none, moderate_cold, severe_cold).
        co_heating_warning: True when temp_c <= 15.0 C, triggering CO safety rules.
        co_safety_notes: Specific carbon monoxide prevention warnings when active.
        myth_flags: Debunked air-quality and winter-heating myths relevant now.
        emergency_numbers: Indian emergency helpline numbers when severe risks apply.
    """

    mask_tier: Literal[
        "none",
        "optional_sensitive",
        "n95_recommended",
        "n95_mandatory",
    ]
    cloth_mask_ineffective: bool = True
    ventilation_window: str
    ventilation_guidance: str
    cold_alert: Literal["none", "moderate_cold", "severe_cold"]
    co_heating_warning: bool
    co_safety_notes: list[str]
    myth_flags: list[str]
    emergency_numbers: list[str]


class ConditionsResponse(BaseModel):
    """Complete response payload for GET /api/v1/conditions.

    Attributes:
        location: Resolved location details.
        pollutants: Current pollutant concentrations.
        naqi: Computed Indian NAQI and WHO guideline comparison.
        weather: Current weather snapshot.
        hourly_window: 24-hour PM2.5 forecast and outdoor windows.
        tomorrow_outlook: Optional Today vs. Tomorrow comparison from 48h forecast.
        safety: Deterministic health and safety flags.
        data_sources: Provenance labels for air quality and weather data.
        fetched_at: UTC ISO-8601 timestamp when the response was assembled.
        is_fallback: True when Open-Meteo AQ fallback was used instead of OpenAQ.
    """

    location: LocationInfo
    pollutants: PollutantReadings
    naqi: NaqiResult
    weather: WeatherSnapshot
    hourly_window: HourlyWindow
    tomorrow_outlook: TomorrowOutlook | None = None
    safety: SafetyFlags
    data_sources: list[str]
    fetched_at: str
    is_fallback: bool
