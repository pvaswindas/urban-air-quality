"""Tests for household risk rules, gear CO overrides, and setup-grounded plans."""

from collections.abc import Iterator
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
import respx
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings, get_settings
from app.main import app
from app.schemas.account import (
    HomeGearSetup,
    HouseholdMember,
    LifestyleSetup,
    UserSetup,
)
from app.schemas.conditions import WeatherSnapshot
from app.schemas.plan import GeminiPlanDraft, RoutineBlock
from app.services.air_client import OPEN_METEO_AQ_URL, clear_air_cache
from app.services.memory_store import clear_memory_store_cache
from app.services.rules import (
    apply_setup_safety_overrides,
    compute_hourly_windows,
    evaluate_household_alerts,
    evaluate_safety_flags,
)
from app.services.weather_client import OPEN_METEO_FORECAST_URL, clear_weather_cache


@pytest.fixture(autouse=True)
def _reset_household_state() -> Iterator[None]:
    """Reset caches, store, and settings around each test."""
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


def test_evaluate_household_alerts_stricter_for_sensitive_members() -> None:
    """Verify asthmatic child receives stricter alert than healthy adult at NAQI 220."""
    weather = WeatherSnapshot(
        temp_c=22.0,
        feels_like_c=22.0,
        humidity_pct=50.0,
        wind_kph=6.0,
        is_cold_wave=False,
    )
    setup = UserSetup(
        members=[
            HouseholdMember(
                id="m1",
                name="Riya",
                relationship="child",
                age_group="child",
                conditions=["asthma"],
                daily_role="school_student",
            ),
            HouseholdMember(
                id="m2",
                name="Vikram",
                relationship="self",
                age_group="adult",
                conditions=["none"],
                daily_role="office_commuter",
            ),
        ]
    )

    alerts = evaluate_household_alerts(
        naqi_index=220,
        pm2_5=96.0,
        weather=weather,
        setup=setup,
    )
    assert len(alerts) == 2
    assert alerts[0].member_name == "Riya"
    assert alerts[0].status == "stay_indoors"
    assert alerts[1].member_name == "Vikram"
    assert alerts[1].status == "mask_needed"


def test_angithi_in_home_gear_triggers_co_warning_even_when_warm() -> None:
    """Verify angithi_charcoal in home_gear triggers CO warning regardless of temp."""
    hourly = compute_hourly_windows([])
    base_safety = evaluate_safety_flags(
        naqi_index=90,
        current_pm25=40.0,
        temp_c=24.0,
        feels_like_c=24.0,
        hourly_window=hourly,
    )
    assert base_safety.co_heating_warning is False

    setup = UserSetup(
        home_gear=HomeGearSetup(heating_cooking=["angithi_charcoal"]),
        lifestyle=LifestyleSetup(commute_mode="two_wheeler"),
    )
    updated = apply_setup_safety_overrides(base_safety, setup, naqi_index=220)
    assert updated.co_heating_warning is True
    assert any("angithi" in note.lower() for note in updated.co_safety_notes)
    assert any("112" in num for num in updated.emergency_numbers)
    assert any("two-wheeler" in myth.lower() for myth in updated.myth_flags)


@respx.mock
async def test_plan_loads_saved_setup_and_returns_member_alerts() -> None:
    """Verify POST /api/v1/plan injects saved UserSetup and returns member_alerts."""
    app.dependency_overrides[get_settings] = lambda: Settings(
        firestore_enabled=False,
        openaq_api_key="",
        gemini_api_key="fake-gemini-key",
        gemini_primary_model="test-primary-model",
        plan_use_llm=True,
    )
    respx.get(OPEN_METEO_AQ_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "current": {"pm2_5": 110.0},
                "hourly": {
                    "time": ["2026-11-27T08:00", "2026-11-27T14:00"],
                    "pm2_5": [150.0, 75.0],
                },
            },
        )
    )
    respx.get(OPEN_METEO_FORECAST_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "current": {
                    "temperature_2m": 20.0,
                    "apparent_temperature": 20.0,
                    "relative_humidity_2m": 55.0,
                    "wind_speed_10m": 7.0,
                },
                "hourly": {
                    "time": ["2026-11-27T08:00", "2026-11-27T14:00"],
                    "temperature_2m": [16.0, 22.0],
                },
            },
        )
    )

    draft = GeminiPlanDraft(
        summary="Shifted Morning Run to afternoon and activated Bedroom Dyson.",
        routine_blocks=[
            RoutineBlock(
                time_label="2:00 PM – 3:00 PM",
                activity="Morning Run",
                risk_level="high",
                action="Wear your N95 mask and keep the run light.",
                mask_required=True,
                why_it_matters="Afternoon dispersion lowers inhaled PM2.5.",
            )
        ],
        indoor_actions=["Run your Bedroom Dyson HEPA purifier."],
        myth_busters=[],
        emergency_triggers=[],
    )
    mock_client = MagicMock()
    mock_client.aio.models.generate_content = AsyncMock(
        return_value=SimpleNamespace(text=draft.model_dump_json())
    )

    guest_headers = {"X-Guest-ID": "guest-household-1234567890"}
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        await client.put(
            "/api/v1/account/setup",
            json={
                "display_name": "Meera",
                "members": [
                    {
                        "id": "m1",
                        "name": "Kabir",
                        "relationship": "child",
                        "age_group": "child",
                        "conditions": ["asthma"],
                        "daily_role": "school_student",
                    }
                ],
                "home_gear": {
                    "indoor_devices": ["hepa_purifier"],
                    "personal_gear": ["n95_ffp2_mask"],
                    "heating_cooking": ["electric_heater"],
                    "custom_items": ["Bedroom Dyson"],
                },
                "lifestyle": {
                    "living_setup": "with_kids",
                    "work_mode": "hybrid",
                    "commute_mode": "car_ac",
                    "activities": [
                        {
                            "id": "a1",
                            "name": "Morning Run",
                            "preferred_time": "07:00",
                            "duration_min": 30,
                            "intensity": "high",
                            "outdoor": True,
                        }
                    ],
                },
                "saved_places": [],
            },
            headers=guest_headers,
        )

        with patch("app.services.planner.genai.Client", return_value=mock_client):
            plan_resp = await client.post(
                "/api/v1/plan",
                json={"city": "Delhi", "persona": "general"},
                headers=guest_headers,
            )

    assert plan_resp.status_code == 200
    data = plan_resp.json()
    assert len(data["member_alerts"]) == 1
    assert data["member_alerts"][0]["member_name"] == "Kabir"
    assert data["member_alerts"][0]["status"] == "stay_indoors"
    assert data["routine_blocks"][0]["why_it_matters"] is not None
    prompt_sent = mock_client.aio.models.generate_content.call_args.kwargs["contents"]
    assert "USER_SETUP" in prompt_sent
    assert "Bedroom Dyson" in prompt_sent
    assert "Morning Run" in prompt_sent


def test_father_and_mother_relationships_escalate_and_match() -> None:
    """Verify father/mother escalate in kids_and_parents and match chat queries."""
    from app.schemas.account import LifestyleSetup
    from app.services.assistant import _match_member_name

    weather = WeatherSnapshot(
        temp_c=18.0,
        feels_like_c=17.0,
        humidity_pct=55.0,
        wind_kph=6.0,
        is_cold_wave=False,
    )
    setup = UserSetup(
        members=[
            HouseholdMember(
                id="m-dad",
                name="Rajesh",
                relationship="father",
                age_group="adult",
                conditions=["none"],
            ),
            HouseholdMember(
                id="m-mom",
                name="Sunita",
                relationship="mother",
                age_group="adult",
                conditions=["none"],
            ),
        ],
        lifestyle=LifestyleSetup(living_setup="kids_and_parents"),
    )

    alerts = evaluate_household_alerts(
        naqi_index=220,
        pm2_5=96.0,
        weather=weather,
        setup=setup,
    )
    assert [a.status for a in alerts] == ["stay_indoors", "stay_indoors"]
    assert _match_member_name("Best walk time for dad?", setup) == "Rajesh"
    assert _match_member_name("Best walk time for mom?", setup) == "Sunita"
