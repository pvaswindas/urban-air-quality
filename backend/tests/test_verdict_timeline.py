"""Unit and API tests for Quick Verdicts, Multi-Place Timeline, and Travel Alert."""

from fastapi.testclient import TestClient

from app.core.config import Settings, get_settings
from app.main import create_app
from app.schemas.conditions import (
    ConditionsResponse,
    HourlyPm25Point,
    HourlyWindow,
    LocationInfo,
    NaqiResult,
    PollutantReadings,
    SafetyFlags,
    TimeWindow,
    WeatherSnapshot,
)
from app.services.memory_store import clear_memory_store_cache


def _test_settings() -> Settings:
    return Settings(
        firestore_enabled=False,
        rate_limit_enabled=False,
        openaq_api_key="",
        gemini_api_key="",
    )


def _mock_conditions(
    *,
    name: str,
    lat: float,
    lon: float,
    naqi_index: int,
    naqi_category: str,
    pm2_5: float,
    temp_c: float = 24.0,
    hourly_points: list[HourlyPm25Point] | None = None,
) -> ConditionsResponse:
    return ConditionsResponse(
        location=LocationInfo(name=name, lat=lat, lon=lon, country="India"),
        pollutants=PollutantReadings(pm2_5=pm2_5, pm10=pm2_5 * 1.4),
        naqi=NaqiResult(
            index=naqi_index,
            category=naqi_category,
            dominant_pollutant="pm2_5",
            sub_indices={"pm2_5": naqi_index},
            who_pm25_multiple=round(pm2_5 / 15.0, 2),
        ),
        weather=WeatherSnapshot(
            temp_c=temp_c,
            feels_like_c=temp_c,
            humidity_pct=55.0,
            wind_kph=8.0,
            is_cold_wave=temp_c <= 10.0,
        ),
        hourly_window=HourlyWindow(
            best_outdoor_window=TimeWindow(
                start_time="2026-01-15T14:00",
                end_time="2026-01-15T15:00",
                avg_pm25=pm2_5,
                avg_temp_c=temp_c,
            ),
            worst_smog_window=TimeWindow(
                start_time="2026-01-15T07:00",
                end_time="2026-01-15T08:00",
                avg_pm25=pm2_5,
                avg_temp_c=temp_c,
            ),
            hourly_pm25_24h=hourly_points or [],
        ),
        safety=SafetyFlags(
            mask_tier="n95_mandatory" if naqi_index > 300 else "none",
            cloth_mask_ineffective=True,
            ventilation_window="2026-01-15T14:00 to 2026-01-15T15:00",
            ventilation_guidance="Ventilate briefly.",
            cold_alert="none",
            co_heating_warning=temp_c <= 15.0,
            co_safety_notes=[],
            myth_flags=[],
            emergency_numbers=[],
        ),
        data_sources=["open_meteo_aq", "open_meteo_weather"],
        fetched_at="2026-01-15T09:00:00+00:00",
        is_fallback=True,
    )


def _create_test_client() -> TestClient:
    clear_memory_store_cache()
    app = create_app()
    app.dependency_overrides[get_settings] = _test_settings
    return TestClient(app)


def test_quick_verdict_severe_vs_good_and_child_asthma(monkeypatch) -> None:
    """Verify go_for_run Severe->skip, Good->go, and child asthma escalation."""
    client = _create_test_client()
    guest_headers = {"X-Guest-ID": "verdict-test-guest-0000001"}

    async def fake_build_conditions(**kwargs):
        city = (kwargs.get("city") or "").lower()
        if "delhi" in city:
            return _mock_conditions(
                name="New Delhi",
                lat=28.6139,
                lon=77.209,
                naqi_index=410,
                naqi_category="Severe",
                pm2_5=260.0,
            )
        return _mock_conditions(
            name="Kozhikode",
            lat=11.2588,
            lon=75.7804,
            naqi_index=45,
            naqi_category="Good",
            pm2_5=22.0,
        )

    monkeypatch.setattr(
        "app.routers.verdict.build_conditions",
        fake_build_conditions,
    )

    severe_res = client.post(
        "/api/v1/verdict",
        json={"activity": "go_for_run", "city": "Delhi"},
        headers=guest_headers,
    )
    assert severe_res.status_code == 200
    severe_data = severe_res.json()
    assert severe_data["verdict"] == "skip"
    assert severe_data["best_window"] == "2:00 PM – 3:00 PM"

    good_res = client.post(
        "/api/v1/verdict",
        json={"activity": "go_for_run", "city": "Kozhikode"},
        headers=guest_headers,
    )
    assert good_res.status_code == 200
    assert good_res.json()["verdict"] == "go"

    # Save household child with asthma and evaluate Moderate-Satisfactory (NAQI 75).
    setup_res = client.put(
        "/api/v1/account/setup",
        headers=guest_headers,
        json={
            "language": "en",
            "members": [
                {
                    "id": "kid-1",
                    "name": "Aarav",
                    "relationship": "child",
                    "age_group": "child",
                    "conditions": ["asthma"],
                    "daily_role": "school_student",
                }
            ],
            "home_gear": {
                "indoor_devices": ["hepa_purifier"],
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
        },
    )
    assert setup_res.status_code == 200

    async def fake_moderate_conditions(**_kwargs):
        return _mock_conditions(
            name="Bengaluru",
            lat=12.9716,
            lon=77.5946,
            naqi_index=75,
            naqi_category="Satisfactory",
            pm2_5=42.0,
        )

    monkeypatch.setattr(
        "app.routers.verdict.build_conditions",
        fake_moderate_conditions,
    )

    kids_res = client.post(
        "/api/v1/verdict",
        json={"activity": "kids_outdoor_play", "city": "Bengaluru"},
        headers=guest_headers,
    )
    assert kids_res.status_code == 200
    kids_data = kids_res.json()
    assert kids_data["verdict"] == "modify"
    assert "inhaler" in kids_data["gear_tip"].lower()


def test_timeline_chronological_order_and_travel_alert(monkeypatch) -> None:
    """Verify chronological sorting of stops and >30 km travel alert logic."""
    client = _create_test_client()
    guest_headers = {"X-Guest-ID": "timeline-test-guest-000001"}

    # Create Office (09:30-18:30) first, then Home (20:00-07:00), and Gym (06:30-07:30).
    for place in [
        {
            "id": "office-1",
            "label": "Office",
            "category": "office",
            "city": "Bengaluru",
            "lat": 12.9352,
            "lon": 77.6245,
            "typical_start": "09:30",
            "typical_end": "18:30",
        },
        {
            "id": "home-1",
            "label": "Home",
            "category": "home",
            "city": "Kozhikode",
            "lat": 11.2588,
            "lon": 75.7804,
            "typical_start": "20:00",
            "typical_end": "07:00",
        },
        {
            "id": "gym-1",
            "label": "Gym",
            "category": "gym",
            "city": "Kozhikode",
            "lat": 11.26,
            "lon": 75.79,
            "typical_start": "06:30",
            "typical_end": "07:30",
        },
    ]:
        res = client.post("/api/v1/account/places", json=place, headers=guest_headers)
        assert res.status_code == 200

    async def fake_timeline_conditions(**kwargs):
        lat = kwargs.get("lat") or 0.0
        if abs(lat - 12.9352) < 0.05:
            return _mock_conditions(
                name="Bengaluru",
                lat=12.9352,
                lon=77.6245,
                naqi_index=140,
                naqi_category="Moderately Polluted",
                pm2_5=72.0,
                hourly_points=[
                    HourlyPm25Point(time="2026-01-15T10:00", pm2_5=72.0, temp_c=25.0),
                    HourlyPm25Point(time="2026-01-15T15:00", pm2_5=68.0, temp_c=27.0),
                ],
            )
        return _mock_conditions(
            name="Kozhikode",
            lat=11.2588,
            lon=75.7804,
            naqi_index=48,
            naqi_category="Good",
            pm2_5=24.0,
            hourly_points=[
                HourlyPm25Point(time="2026-01-15T06:00", pm2_5=24.0, temp_c=26.0),
                HourlyPm25Point(time="2026-01-15T21:00", pm2_5=26.0, temp_c=25.0),
            ],
        )

    monkeypatch.setattr(
        "app.services.timeline.build_conditions",
        fake_timeline_conditions,
    )

    # Away from Home: New Delhi (28.6139, 77.2090) -> > 1,800 km from Kozhikode.
    away_res = client.get(
        "/api/v1/account/timeline",
        params={"current_lat": 28.6139, "current_lon": 77.209, "current_naqi": 340},
        headers=guest_headers,
    )
    assert away_res.status_code == 200
    away_data = away_res.json()
    assert [s["label"] for s in away_data["stops"]] == ["Gym", "Office", "Home"]
    assert away_data["stops"][0]["time_window"] == "6:30 AM – 7:30 AM"
    assert away_data["travel_alert"] is not None
    assert away_data["travel_alert"]["away_from_home"] is True
    assert away_data["travel_alert"]["distance_km"] > 30.0
    assert "Kozhikode" in away_data["travel_alert"]["summary"]

    # Near Home: Kozhikode (11.26, 75.785) -> < 30 km, travel_alert must be None.
    near_res = client.get(
        "/api/v1/account/timeline",
        params={"current_lat": 11.26, "current_lon": 75.785, "current_naqi": 48},
        headers=guest_headers,
    )
    assert near_res.status_code == 200
    assert near_res.json()["travel_alert"] is None
