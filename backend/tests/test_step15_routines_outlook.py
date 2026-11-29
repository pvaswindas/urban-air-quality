"""Unit and API tests for Step 15 per-member routines, 48h outlook, and insights."""

from collections.abc import Iterator

import httpx
import pytest
import respx
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings, get_settings
from app.main import app
from app.schemas.account import (
    HomeGearSetup,
    HouseholdMember,
    MemberRoutine,
    SavedPlace,
    UserSetup,
)
from app.schemas.conditions import (
    ConditionsResponse,
    HourlyPm25Point,
    HourlyWindow,
    LocationInfo,
    NaqiResult,
    PollutantReadings,
    SafetyFlags,
    WeatherSnapshot,
)
from app.services.air_client import OPEN_METEO_AQ_URL, clear_air_cache
from app.services.memory_store import clear_memory_store_cache
from app.services.rules import build_proactive_insights, compute_tomorrow_outlook
from app.services.weather_client import OPEN_METEO_FORECAST_URL, clear_weather_cache


@pytest.fixture(autouse=True)
def _reset_caches_and_settings() -> Iterator[None]:
    """Reset caches and force deterministic fallback settings per test."""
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


def _make_48h_points(
    today_pm: float,
    tomorrow_pm: list[float],
) -> list[HourlyPm25Point]:
    """Build 48 hourly forecast points spanning today (24h) and tomorrow (24h)."""
    points: list[HourlyPm25Point] = []
    for hour in range(24):
        points.append(
            HourlyPm25Point(
                time=f"2026-11-27T{hour:02d}:00",
                pm2_5=today_pm,
                temp_c=18.0,
            )
        )
    for hour in range(24):
        points.append(
            HourlyPm25Point(
                time=f"2026-11-28T{hour:02d}:00",
                pm2_5=tomorrow_pm[hour],
                temp_c=17.0,
            )
        )
    return points


def _make_conditions(
    *,
    naqi_index: int = 230,
    category: str = "Poor",
    tomorrow_comparison: str = "worse",
    tomorrow_peak: int = 285,
) -> ConditionsResponse:
    """Create a synthetic ConditionsResponse for proactive insight testing."""
    hourly_48h = _make_48h_points(
        today_pm=85.0,
        tomorrow_pm=[
            125.0 if h in (19, 20) else 95.0 if tomorrow_comparison == "worse" else 40.0
            for h in range(24)
        ],
    )
    outlook = compute_tomorrow_outlook(hourly_48h, today_naqi=naqi_index)
    if outlook is not None:
        outlook = outlook.model_copy(
            update={
                "comparison": tomorrow_comparison,
                "peak_naqi": tomorrow_peak,
            }
        )
    return ConditionsResponse(
        location=LocationInfo(name="Pune", lat=18.52, lon=73.85),
        pollutants=PollutantReadings(pm2_5=96.0, pm10=160.0),
        naqi=NaqiResult(
            index=naqi_index,
            category=category,
            dominant_pollutant="pm2_5",
            sub_indices={"pm2_5": naqi_index},
            who_pm25_multiple=6.4,
        ),
        weather=WeatherSnapshot(
            temp_c=19.0,
            feels_like_c=18.5,
            humidity_pct=60.0,
            wind_kph=7.5,
            is_cold_wave=False,
        ),
        hourly_window=HourlyWindow(hourly_pm25_24h=hourly_48h[:24]),
        tomorrow_outlook=outlook,
        safety=SafetyFlags(
            mask_tier="n95_recommended",
            ventilation_window="2:00 PM to 4:00 PM",
            ventilation_guidance="Use HEPA filtration indoors.",
            cold_alert="none",
            co_heating_warning=False,
            co_safety_notes=[],
            myth_flags=[],
            emergency_numbers=[],
        ),
        data_sources=["open_meteo_air_quality (modelled_estimate)"],
        fetched_at="2026-11-27T09:00:00+00:00",
        is_fallback=True,
    )


def test_compute_tomorrow_outlook_trends_and_12h_format() -> None:
    """Verify 48h forecast produces better/similar/worse trends with 12h times."""
    worse_series = _make_48h_points(
        today_pm=45.0,
        tomorrow_pm=[120.0 if h == 19 else 95.0 for h in range(24)],
    )
    worse = compute_tomorrow_outlook(worse_series, today_naqi=75)
    assert worse is not None
    assert worse.comparison == "worse"
    assert worse.peak_time == "7:00 PM"
    assert "2026-" not in worse.peak_time
    assert "2026-" not in worse.best_window
    assert "2026-" not in worse.summary
    assert "AM" in worse.best_window or "PM" in worse.best_window

    better_series = _make_48h_points(
        today_pm=105.0,
        tomorrow_pm=[25.0 if h == 14 else 40.0 for h in range(24)],
    )
    better = compute_tomorrow_outlook(better_series, today_naqi=250)
    assert better is not None
    assert better.comparison == "better"
    assert "cleaner" in better.summary.lower()

    similar_series = _make_48h_points(
        today_pm=55.0,
        tomorrow_pm=[55.0 for _ in range(24)],
    )
    similar = compute_tomorrow_outlook(similar_series, today_naqi=92)
    assert similar is not None
    assert similar.comparison == "similar"


async def test_member_routines_persist_across_setup_put_and_get() -> None:
    """Verify per-member commute and weekday/weekend routines persist cleanly."""
    headers = {"X-Guest-ID": "guest-step15-routines-0001"}
    transport = ASGITransport(app=app)
    payload = {
        "language": "en",
        "members": [
            {
                "id": "m-kid-1",
                "name": "Aarav",
                "relationship": "child",
                "age_group": "child",
                "conditions": ["asthma"],
                "daily_role": "school_student",
                "commute_mode": "school_bus",
                "open_to_public_transit": False,
                "routines": [
                    {
                        "id": "r-play",
                        "name": "After-school play",
                        "day_type": "weekday",
                        "preferred_time": "16:00",
                        "duration_min": 45,
                        "intensity": "high",
                        "outdoor": True,
                        "place_label": "School",
                    },
                    {
                        "id": "r-park",
                        "name": "Sunday cycling",
                        "day_type": "weekend",
                        "preferred_time": "08:30",
                        "duration_min": 60,
                        "intensity": "moderate",
                        "outdoor": True,
                    },
                ],
            }
        ],
        "home_gear": {
            "indoor_devices": [],
            "personal_gear": ["n95_ffp2_mask"],
            "heating_cooking": [],
            "custom_items": [],
        },
        "lifestyle": {
            "living_setup": "with_kids",
            "work_mode": "office",
            "commute_mode": "car_ac",
            "wake_time": "07:00",
            "sleep_time": "22:30",
            "activities": [],
        },
        "saved_places": [],
    }

    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        put_resp = await client.put(
            "/api/v1/account/setup",
            json=payload,
            headers=headers,
        )
        assert put_resp.status_code == 200

        me_resp = await client.get("/api/v1/account/me", headers=headers)
        assert me_resp.status_code == 200
        saved_member = me_resp.json()["setup"]["members"][0]
        assert saved_member["commute_mode"] == "school_bus"
        assert saved_member["open_to_public_transit"] is False
        assert len(saved_member["routines"]) == 2
        assert saved_member["routines"][0]["day_type"] == "weekday"
        assert saved_member["routines"][1]["day_type"] == "weekend"


def test_build_proactive_insights_and_transit_opt_in() -> None:
    """Verify proactive insights cover gear, gym, outlook, and transit opt-in."""
    conditions = _make_conditions(
        naqi_index=230,
        category="Poor",
        tomorrow_comparison="worse",
        tomorrow_peak=290,
    )
    setup_no_transit = UserSetup(
        members=[
            HouseholdMember(
                id="m-1",
                name="Meera",
                relationship="self",
                age_group="adult",
                conditions=["none"],
                commute_mode="car_ac",
                open_to_public_transit=False,
            )
        ],
        home_gear=HomeGearSetup(indoor_devices=[]),
        saved_places=[
            SavedPlace(
                id="p-gym",
                label="Neighborhood Gym",
                category="gym",
                city="Pune",
                lat=18.52,
                lon=73.85,
            )
        ],
    )

    insights_closed = build_proactive_insights(conditions, setup_no_transit, "weekday")
    categories_closed = {ins.category for ins in insights_closed}
    assert "tomorrow_heads_up" in categories_closed
    assert "home_gear" in categories_closed
    assert "place_environment" in categories_closed
    assert "commute" not in categories_closed

    setup_open_transit = setup_no_transit.model_copy(
        update={
            "members": [
                setup_no_transit.members[0].model_copy(
                    update={"open_to_public_transit": True}
                )
            ]
        }
    )
    insights_open = build_proactive_insights(conditions, setup_open_transit, "weekday")
    categories_open = {ins.category for ins in insights_open}
    assert "commute" in categories_open


@respx.mock
async def test_plan_endpoint_respects_day_type_and_returns_insights_and_tradeoff() -> (
    None
):
    """Verify POST /api/v1/plan filters routines by weekday vs weekend."""
    times = [
        f"2026-11-27T{h:02d}:00" if h < 24 else f"2026-11-28T{h - 24:02d}:00"
        for h in range(48)
    ]
    pm25 = [95.0 if h < 24 else 115.0 for h in range(48)]
    temps = [19.0 for _ in range(48)]

    respx.get(OPEN_METEO_AQ_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "current": {"pm2_5": 95.0, "pm10": 150.0},
                "hourly": {"time": times, "pm2_5": pm25},
            },
        )
    )
    respx.get(OPEN_METEO_FORECAST_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "current": {
                    "temperature_2m": 19.0,
                    "apparent_temperature": 18.5,
                    "relative_humidity_2m": 58.0,
                    "wind_speed_10m": 6.5,
                },
                "hourly": {"time": times, "temperature_2m": temps},
            },
        )
    )

    headers = {"X-Guest-ID": "guest-step15-plan-00000001"}
    setup = UserSetup(
        members=[
            HouseholdMember(
                id="m-1",
                name="Riya",
                relationship="child",
                age_group="child",
                conditions=["asthma"],
                commute_mode="school_bus",
                open_to_public_transit=False,
                routines=[
                    MemberRoutine(
                        id="r-wd",
                        name="After-school play",
                        day_type="weekday",
                        preferred_time="16:00",
                        outdoor=True,
                    ),
                    MemberRoutine(
                        id="r-we",
                        name="Weekend park picnic",
                        day_type="weekend",
                        preferred_time="11:00",
                        outdoor=True,
                    ),
                ],
            )
        ],
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        put_resp = await client.put(
            "/api/v1/account/setup",
            json=setup.model_dump(),
            headers=headers,
        )
        assert put_resp.status_code == 200

        wd_resp = await client.post(
            "/api/v1/plan",
            json={"city": "Pune", "day_type": "weekday"},
            headers=headers,
        )
        assert wd_resp.status_code == 200
        wd_data = wd_resp.json()
        assert wd_data["day_type"] == "weekday"
        assert wd_data["conditions"]["tomorrow_outlook"] is not None
        assert len(wd_data["proactive_insights"]) >= 1
        wd_activities = [b["activity"] for b in wd_data["routine_blocks"]]
        assert "After-school play" in wd_activities
        assert "Weekend park picnic" not in wd_activities
        play_block = next(
            b for b in wd_data["routine_blocks"] if b["activity"] == "After-school play"
        )
        assert play_block["member_name"] == "Riya"
        assert play_block["trade_off"] is not None

        we_resp = await client.post(
            "/api/v1/plan",
            json={"city": "Pune", "day_type": "weekend"},
            headers=headers,
        )
        assert we_resp.status_code == 200
        we_data = we_resp.json()
        assert we_data["day_type"] == "weekend"
        we_activities = [b["activity"] for b in we_data["routine_blocks"]]
        assert "Weekend park picnic" in we_activities
        assert "After-school play" not in we_activities
