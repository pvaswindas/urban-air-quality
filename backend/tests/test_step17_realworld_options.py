"""Unit and API tests for Build Step 17 real-world setup options and rules."""

from collections.abc import Iterator

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings, get_settings
from app.main import app
from app.schemas.account import (
    HomeGearSetup,
    HouseholdMember,
    LifestyleSetup,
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
    WeatherSnapshot,
)
from app.services.memory_store import clear_memory_store_cache
from app.services.rules import (
    apply_setup_safety_overrides,
    build_proactive_insights,
    evaluate_household_alerts,
    evaluate_safety_flags,
)
from app.services.verdict import evaluate_quick_verdict


@pytest.fixture(autouse=True)
def _reset_caches_and_settings() -> Iterator[None]:
    """Reset MemoryStore and force deterministic settings per test."""
    clear_memory_store_cache()
    app.dependency_overrides[get_settings] = lambda: Settings(
        firestore_enabled=False,
        openaq_api_key="",
        gemini_api_key="",
    )
    yield
    app.dependency_overrides.clear()
    clear_memory_store_cache()


def _make_conditions(
    naqi_index: int = 240, category: str = "Poor"
) -> ConditionsResponse:
    """Create a synthetic ConditionsResponse at a target NAQI level."""
    points = [
        HourlyPm25Point(time=f"2026-11-27T{h:02d}:00", pm2_5=105.0, temp_c=19.0)
        for h in range(24)
    ]
    hourly_win = HourlyWindow(hourly_pm25_24h=points)
    safety = evaluate_safety_flags(
        naqi_index=naqi_index,
        current_pm25=105.0,
        temp_c=19.0,
        feels_like_c=19.0,
        hourly_window=hourly_win,
    )
    return ConditionsResponse(
        location=LocationInfo(name="Jaipur", lat=26.91, lon=75.79),
        naqi=NaqiResult(
            index=naqi_index,
            category=category,
            dominant_pollutant="pm2_5",
            sub_indices={"pm2_5": naqi_index},
        ),
        pollutants=PollutantReadings(pm2_5=105.0, pm10=160.0),
        weather=WeatherSnapshot(
            temp_c=19.0,
            feels_like_c=19.0,
            humidity_pct=55.0,
            wind_kph=8.0,
            is_cold_wave=False,
        ),
        safety=safety,
        hourly_window=hourly_win,
        data_sources=["open-meteo-aq", "open-meteo-weather"],
        fetched_at="2026-11-27T11:00:00Z",
        is_fallback=True,
    )


async def test_put_account_setup_persists_step17_realworld_fields() -> None:
    """Verify Step 17 living setup, pets, gear, roles, and places persist cleanly."""
    payload = {
        "display_name": "Meera",
        "language": "en",
        "members": [
            {
                "id": "m-toddler",
                "name": "Aaru",
                "relationship": "child",
                "age_group": "infant",
                "conditions": ["sensitive_eyes"],
                "daily_role": "infant_toddler",
                "commute_mode": "auto_rickshaw",
                "open_to_public_transit": False,
                "routines": [],
            },
            {
                "id": "m-parent",
                "name": "Dadi",
                "relationship": "elderly",
                "age_group": "senior",
                "conditions": ["none"],
                "daily_role": "retired",
                "commute_mode": "auto_rickshaw",
                "open_to_public_transit": False,
                "routines": [],
            },
        ],
        "home_gear": {
            "indoor_devices": ["desert_air_cooler", "standard_split_ac"],
            "personal_gear": ["cloth_surgical_mask"],
            "heating_cooking": ["incense_mosquito_coil"],
            "custom_items": [],
        },
        "lifestyle": {
            "living_setup": "kids_and_parents",
            "pets": ["dog", "bird"],
            "work_mode": "hybrid",
            "commute_mode": "auto_rickshaw",
            "wake_time": "06:30",
            "sleep_time": "22:30",
            "activities": [],
        },
        "saved_places": [
            {
                "id": "p-park",
                "label": "Central Park",
                "category": "park",
                "city": "Jaipur",
                "lat": 26.902,
                "lon": 75.805,
            },
            {
                "id": "p-daycare",
                "label": "Little Steps Daycare",
                "category": "college_daycare",
                "city": "Jaipur",
                "lat": 26.912,
                "lon": 75.795,
            },
        ],
    }

    headers = {"X-Guest-ID": "guest-step17-schema-000001"}
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        put_resp = await client.put(
            "/api/v1/account/setup",
            json=payload,
            headers=headers,
        )
        assert put_resp.status_code == 200
        saved = put_resp.json()["setup"]
        assert saved["lifestyle"]["living_setup"] == "kids_and_parents"
        assert saved["lifestyle"]["pets"] == ["dog", "bird"]
        assert saved["lifestyle"]["commute_mode"] == "auto_rickshaw"
        assert saved["members"][0]["daily_role"] == "infant_toddler"
        assert saved["members"][0]["conditions"] == ["sensitive_eyes"]
        assert "desert_air_cooler" in saved["home_gear"]["indoor_devices"]
        assert "standard_split_ac" in saved["home_gear"]["indoor_devices"]
        assert "cloth_surgical_mask" in saved["home_gear"]["personal_gear"]
        assert "incense_mosquito_coil" in saved["home_gear"]["heating_cooking"]
        assert [p["category"] for p in saved["saved_places"]] == [
            "park",
            "college_daycare",
        ]

        me_resp = await client.get("/api/v1/account/me", headers=headers)
        assert me_resp.status_code == 200
        assert me_resp.json()["setup"]["lifestyle"]["pets"] == ["dog", "bird"]


def test_proactive_insights_and_overrides_cover_step17_gear_pets_and_commute() -> None:
    """Verify Poor NAQI generates insights for cooler, coils, cloth mask, auto, pets."""
    conditions = _make_conditions(naqi_index=240, category="Poor")
    setup = UserSetup(
        members=[
            HouseholdMember(
                id="m-auto",
                name="Rohan",
                relationship="self",
                age_group="adult",
                conditions=["sensitive_eyes"],
                commute_mode="auto_rickshaw",
            )
        ],
        home_gear=HomeGearSetup(
            indoor_devices=["desert_air_cooler", "standard_split_ac"],
            personal_gear=["cloth_surgical_mask"],
            heating_cooking=["incense_mosquito_coil"],
        ),
        lifestyle=LifestyleSetup(
            living_setup="kids_and_parents",
            pets=["dog", "bird"],
            commute_mode="auto_rickshaw",
        ),
        saved_places=[
            SavedPlace(
                id="p-1",
                label="Jawahar Circle Park",
                category="park",
                city="Jaipur",
                lat=26.84,
                lon=75.80,
            )
        ],
    )

    insights = build_proactive_insights(conditions, setup, "weekday")
    titles = " | ".join(ins.title for ins in insights)
    details = " | ".join(ins.detail for ins in insights)

    assert "Desert cooler draws outdoor haze indoors" in titles
    assert "Pause burning incense or mosquito coils tonight" in titles
    assert "Upgrade to a fitted N95 on high-pollution days" in titles
    assert "Protect pet birds from outdoor smoke and fumes" in titles
    assert "Keep dog walks brief in cleaner hours" in titles
    assert "Auto-rickshaw commute protection" in titles
    assert "Jawahar Circle Park" in titles
    assert "evaporative air coolers pull unfiltered outdoor dust" in details

    updated_safety = apply_setup_safety_overrides(
        conditions.safety,
        setup,
        conditions.naqi.index,
    )
    assert any("auto-rickshaws" in flag.lower() for flag in updated_safety.myth_flags)

    open_win_verdict = evaluate_quick_verdict(
        activity="open_windows",
        conditions=conditions,
        setup=setup,
    )
    assert "cooler" in open_win_verdict.gear_tip.lower()

    walk_verdict = evaluate_quick_verdict(
        activity="evening_walk",
        conditions=conditions,
        setup=setup,
    )
    assert "dog" in walk_verdict.gear_tip.lower()


def test_evaluate_household_alerts_handles_infant_toddler_and_sensitive_eyes() -> None:
    """Verify infant_toddler and sensitive_eyes receive grounded alerts at NAQI 160."""
    conditions = _make_conditions(naqi_index=160, category="Moderate")
    setup = UserSetup(
        lifestyle=LifestyleSetup(living_setup="kids_and_parents"),
        members=[
            HouseholdMember(
                id="m-toddler",
                name="Vihaan",
                relationship="child",
                age_group="child",
                daily_role="infant_toddler",
                conditions=["none"],
            ),
            HouseholdMember(
                id="m-eyes",
                name="Neha",
                relationship="self",
                age_group="adult",
                daily_role="office_commuter",
                conditions=["sensitive_eyes"],
            ),
        ],
    )

    alerts = evaluate_household_alerts(
        naqi_index=160,
        pm2_5=78.0,
        weather=conditions.weather,
        setup=setup,
    )
    by_name = {a.member_name: a for a in alerts}
    assert by_name["Vihaan"].status == "stay_indoors"
    assert by_name["Neha"].status == "mask_needed"
    assert "eyewear" in by_name["Neha"].guidance.lower()
