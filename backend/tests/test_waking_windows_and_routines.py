"""Tests for waking-hour windows, user-owned routines, and clean city resolution."""

from collections.abc import Iterator

import httpx
import pytest
import respx
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings, get_settings
from app.main import app
from app.schemas.assistant import AssistantChatRequest
from app.schemas.conditions import (
    ConditionsResponse,
    HourlyPm25Point,
    LocationInfo,
    NaqiResult,
    PollutantReadings,
    WeatherSnapshot,
)
from app.schemas.plan import PlanRequest, PlanRoutineItem
from app.services.air_client import OPEN_METEO_AQ_URL, clear_air_cache
from app.services.assistant import run_assistant_chat
from app.services.memory_store import clear_memory_store_cache
from app.services.planner import build_deterministic_fallback_plan
from app.services.rules import (
    compute_hourly_windows,
    compute_tomorrow_outlook,
    evaluate_safety_flags,
    extract_local_hour,
)
from app.services.weather_client import OPEN_METEO_FORECAST_URL, clear_weather_cache


@pytest.fixture(autouse=True)
def _reset_state() -> Iterator[None]:
    """Reset caches and force deterministic settings around each test."""
    clear_air_cache()
    clear_weather_cache()
    clear_memory_store_cache()
    app.dependency_overrides[get_settings] = lambda: Settings(
        firestore_enabled=False,
        openaq_api_key="",
        gemini_api_key="",
    )
    yield
    app.dependency_overrides.clear()
    clear_air_cache()
    clear_weather_cache()
    clear_memory_store_cache()


def _make_night_extremes_24h() -> list[HourlyPm25Point]:
    """Build 24h series whose min is 2-3 AM (12) and max is 12-1 AM (240)."""
    points: list[HourlyPm25Point] = []
    for hour in range(24):
        if hour in (0, 1):
            pm = 240.0  # Midnight/1 AM peak
        elif hour in (2, 3):
            pm = 12.0  # 2-3 AM mathematical minimum
        elif hour == 4 or hour >= 22:
            pm = 18.0  # Late night / pre-dawn low
        elif hour in (7, 8, 9):
            pm = 145.0  # Morning peak in waking hours
        elif hour in (13, 14):
            pm = 45.0  # Cleanest daytime midday
        elif hour in (17, 18):
            pm = 78.0
        else:
            pm = 105.0
        points.append(
            HourlyPm25Point(
                time=f"2026-11-30T{hour:02d}:00",
                pm2_5=pm,
                temp_c=14.0 if hour < 7 else 22.0,
            )
        )
    return points


def _make_conditions_with_series(
    *,
    pm25_series: list[HourlyPm25Point],
    current_naqi: int = 215,
    current_category: str = "Poor",
    current_pm25: float = 94.0,
    city_name: str = "Pune",
) -> ConditionsResponse:
    """Create a synthetic ConditionsResponse built through waking-hour rules."""
    hw = compute_hourly_windows(pm25_series)
    flags = evaluate_safety_flags(
        naqi_index=current_naqi,
        current_pm25=current_pm25,
        temp_c=20.0,
        feels_like_c=19.5,
        hourly_window=hw,
    )
    return ConditionsResponse(
        location=LocationInfo(name=city_name, lat=18.52, lon=73.85),
        pollutants=PollutantReadings(pm2_5=current_pm25, pm10=160.0),
        naqi=NaqiResult(
            index=current_naqi,
            category=current_category,
            dominant_pollutant="pm2_5",
            sub_indices={"pm2_5": current_naqi},
            who_pm25_multiple=round(current_pm25 / 15.0, 1),
        ),
        weather=WeatherSnapshot(
            temp_c=20.0,
            feels_like_c=19.5,
            humidity_pct=55.0,
            wind_speed_10m=8.0,
            wind_kph=8.0,
            is_cold_wave=False,
        ),
        hourly_window=hw,
        tomorrow_outlook=compute_tomorrow_outlook(
            pm25_series + pm25_series, today_naqi=current_naqi
        ),
        safety=flags,
        data_sources=["open_meteo_air_quality (modelled_estimate)"],
        fetched_at="2026-11-30T08:00:00+00:00",
        is_fallback=True,
    )


def test_waking_hour_windows_exclude_night_minima_and_midnight_peaks() -> None:
    """Ensure 2 AM minimums and 12 AM peaks never surface in outdoor/vent windows."""
    series = _make_night_extremes_24h()
    hw = compute_hourly_windows(series)

    assert hw.best_outdoor_window is not None
    assert 5 <= (extract_local_hour(hw.best_outdoor_window.start_time) or -1) <= 20
    assert 5 <= (extract_local_hour(hw.best_outdoor_window.end_time) or -1) <= 21
    assert hw.best_outdoor_window.start_time == "2026-11-30T13:00"

    assert hw.morning_window is not None
    assert 5 <= (extract_local_hour(hw.morning_window.start_time) or -1) <= 9
    assert 5 <= (extract_local_hour(hw.morning_window.end_time) or -1) <= 10

    assert hw.afternoon_evening_window is not None
    assert (
        15 <= (extract_local_hour(hw.afternoon_evening_window.start_time) or -1) <= 19
    )
    assert 15 <= (extract_local_hour(hw.afternoon_evening_window.end_time) or -1) <= 20

    assert hw.ventilation_window_slot is not None
    assert 6 <= (extract_local_hour(hw.ventilation_window_slot.start_time) or -1) <= 19
    assert 6 <= (extract_local_hour(hw.ventilation_window_slot.end_time) or -1) <= 20

    assert hw.worst_smog_window is not None
    assert 5 <= (extract_local_hour(hw.worst_smog_window.start_time) or -1) <= 21
    assert 5 <= (extract_local_hour(hw.worst_smog_window.end_time) or -1) <= 22
    assert hw.worst_smog_window.start_time == "2026-11-30T07:00"

    flags = evaluate_safety_flags(
        naqi_index=180,
        current_pm25=75.0,
        temp_c=20.0,
        feels_like_c=19.5,
        hourly_window=hw,
    )
    assert "02:00" not in flags.ventilation_window
    assert "2:00 AM" not in flags.ventilation_guidance
    assert "3:00 AM" not in flags.ventilation_guidance

    outlook = compute_tomorrow_outlook(series + series, today_naqi=180)
    assert outlook is not None
    for night_str in (
        "12:00 AM",
        "1:00 AM",
        "2:00 AM",
        "3:00 AM",
        "4:00 AM",
        "11:00 PM",
    ):
        assert night_str not in outlook.best_window
        assert night_str not in outlook.peak_time


async def test_plan_and_assistant_never_emit_nighttime_slots() -> None:
    """Verify fallback plan and assistant chat reject midnight/2 AM suggestions."""
    series = _make_night_extremes_24h()
    conditions = _make_conditions_with_series(pm25_series=series)
    plan = build_deterministic_fallback_plan(
        PlanRequest(city="Pune", activities=["Morning walk", "Grocery shopping"]),
        conditions,
    )
    combined_plan_text = " ".join(
        [plan.summary, *plan.indoor_actions]
        + [
            f"{b.time_label} {b.activity} {b.action} "
            f"{b.trade_off or ''} {b.why_it_matters or ''}"
            for b in plan.routine_blocks
        ]
    )
    for night_str in (
        "12:00 AM",
        "1:00 AM",
        "2:00 AM",
        "3:00 AM",
        "4:00 AM",
        "11:00 PM",
    ):
        assert night_str not in combined_plan_text

    chat_res = await run_assistant_chat(
        request=AssistantChatRequest(
            message="Can I go grocery shopping at 5:00 PM?",
            city="Pune",
        ),
        conditions=conditions,
        setup=None,
        gemini_api_key="",
    )
    for night_str in (
        "12:00 AM",
        "1:00 AM",
        "2:00 AM",
        "3:00 AM",
        "4:00 AM",
        "11:00 PM",
    ):
        assert night_str not in chat_res.reply
        if chat_res.suggested_plan is not None:
            assert night_str not in chat_res.suggested_plan.time_window
    assert "if you still go" in chat_res.reply.lower()
    assert "optional cleaner window" in chat_res.reply.lower()


def test_user_owned_routines_use_chosen_times_and_three_tier_guidance() -> None:
    """Verify user routines replace generic defaults with empathetic tiered guidance."""
    series = _make_night_extremes_24h()
    poor_conditions = _make_conditions_with_series(
        pm25_series=series,
        current_naqi=215,
        current_category="Poor",
        current_pm25=94.0,
    )
    custom_items = [
        PlanRoutineItem(
            id="r1",
            name="Morning walk",
            preferred_time="07:00",
            end_time="08:00",
            outdoor=True,
        ),
        PlanRoutineItem(
            id="r2",
            name="Shopping",
            preferred_time="17:00",
            end_time="18:00",
            outdoor=True,
        ),
    ]
    poor_plan = build_deterministic_fallback_plan(
        PlanRequest(city="Pune", custom_routines=custom_items),
        poor_conditions,
    )
    activities = [b.activity for b in poor_plan.routine_blocks]
    assert activities == ["Morning walk", "Shopping"]
    assert poor_plan.routine_blocks[0].time_label == "7:00 AM – 8:00 AM"
    assert poor_plan.routine_blocks[1].time_label == "5:00 PM – 6:00 PM"
    assert "If you still go:" in poor_plan.routine_blocks[1].action
    assert poor_plan.routine_blocks[1].trade_off is not None
    assert "Health impact:" in poor_plan.routine_blocks[1].trade_off

    # Verify Severe AQI framing: avoid/postpone + If you must step out
    severe_series = [
        HourlyPm25Point(
            time=pt.time, pm2_5=260.0 if pt.pm2_5 > 60 else 190.0, temp_c=20.0
        )
        for pt in series
    ]
    severe_conditions = _make_conditions_with_series(
        pm25_series=severe_series,
        current_naqi=380,
        current_category="Severe",
        current_pm25=230.0,
    )
    severe_plan = build_deterministic_fallback_plan(
        PlanRequest(city="Pune", custom_routines=custom_items),
        severe_conditions,
    )
    assert "Avoid or postpone" in severe_plan.routine_blocks[0].action
    assert "If you must step out:" in severe_plan.routine_blocks[0].action

    # Verify Good AQI framing: reassuring confirmation without rigid alarms
    good_series = [
        HourlyPm25Point(time=pt.time, pm2_5=18.0, temp_c=24.0) for pt in series
    ]
    good_conditions = _make_conditions_with_series(
        pm25_series=good_series,
        current_naqi=32,
        current_category="Good",
        current_pm25=18.0,
    )
    good_plan = build_deterministic_fallback_plan(
        PlanRequest(city="Pune", custom_routines=custom_items),
        good_conditions,
    )
    assert "Good time for Morning walk" in good_plan.routine_blocks[0].action


@respx.mock
async def test_plan_resolves_kozhikode_and_never_leaks_raw_coordinates() -> None:
    """Verify lat/lon 11.22, 75.80 resolves to Kozhikode instead of raw coordinates."""
    times = [f"2026-11-30T{h:02d}:00" for h in range(24)]
    pm25 = [45.0 for _ in range(24)]
    temps = [27.0 for _ in range(24)]

    respx.get(OPEN_METEO_AQ_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "current": {"pm2_5": 45.0, "pm10": 95.0},
                "hourly": {"time": times, "pm2_5": pm25},
            },
        )
    )
    respx.get(OPEN_METEO_FORECAST_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "current": {
                    "temperature_2m": 27.0,
                    "apparent_temperature": 29.0,
                    "relative_humidity_2m": 72.0,
                    "wind_speed_10m": 10.0,
                },
                "hourly": {"time": times, "temperature_2m": temps},
            },
        )
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        resp = await client.post(
            "/api/v1/plan",
            json={"lat": 11.22, "lon": 75.80},
        )
    assert resp.status_code == 200
    data = resp.json()
    assert "11.22" not in data["summary"]
    assert "75.80" not in data["summary"]
    assert "Kozhikode" in data["summary"]
    assert data["conditions"]["location"]["name"] == "Kozhikode"

    # Unknown remote coordinates fall back to location_label or Your local area
    respx.get(OPEN_METEO_AQ_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "current": {"pm2_5": 45.0, "pm10": 95.0},
                "hourly": {"time": times, "pm2_5": pm25},
            },
        )
    )
    respx.get(OPEN_METEO_FORECAST_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "current": {
                    "temperature_2m": 27.0,
                    "apparent_temperature": 29.0,
                    "relative_humidity_2m": 72.0,
                    "wind_speed_10m": 10.0,
                },
                "hourly": {"time": times, "temperature_2m": temps},
            },
        )
    )
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        far_resp = await client.post(
            "/api/v1/plan",
            json={"lat": 10.52, "lon": 76.21, "location_label": "Thrissur"},
        )
    assert far_resp.status_code == 200
    far_data = far_resp.json()
    assert "10.52" not in far_data["summary"]
    assert "Thrissur" in far_data["summary"]
