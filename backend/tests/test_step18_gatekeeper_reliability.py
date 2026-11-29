"""Tests for Build Step 18: chat gatekeeper, geocoding rank, resilience, and schemas."""

from collections.abc import Iterator
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
import respx
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings, get_settings
from app.main import app
from app.schemas.account import HouseholdMember, SavedPlace, UserSetup
from app.schemas.assistant import SavedAssistantPlan
from app.schemas.conditions import (
    ConditionsResponse,
    HourlyWindow,
    LocationInfo,
    NaqiResult,
    PollutantReadings,
    SafetyFlags,
    WeatherSnapshot,
)
from app.services.air_client import OPEN_METEO_AQ_URL, clear_air_cache
from app.services.assistant import _GeminiAssistantDraft
from app.services.location import OPEN_METEO_GEOCODE_URL, clear_location_caches
from app.services.memory_store import clear_memory_store_cache
from app.services.verdict import evaluate_quick_verdict
from app.services.weather_client import OPEN_METEO_FORECAST_URL, clear_weather_cache


@pytest.fixture(autouse=True)
def _reset_step18_state() -> Iterator[None]:
    """Reset caches, store, and settings overrides around each test."""
    clear_air_cache()
    clear_weather_cache()
    clear_location_caches()
    clear_memory_store_cache()
    app.dependency_overrides[get_settings] = lambda: Settings(
        firestore_enabled=False,
        openaq_api_key="",
        gemini_api_key="",
        rate_limit_enabled=False,
    )
    yield
    app.dependency_overrides.clear()
    clear_air_cache()
    clear_weather_cache()
    clear_location_caches()
    clear_memory_store_cache()


def _mock_open_meteo_ok(pm25: float = 110.0, temp_c: float = 19.0) -> None:
    """Register healthy Open-Meteo AQ and weather responses."""
    times = [f"2026-11-28T{hour:02d}:00" for hour in range(24)]
    respx.get(OPEN_METEO_AQ_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "current": {"pm2_5": pm25, "pm10": 150.0},
                "hourly": {"time": times, "pm2_5": [pm25] * 24},
            },
        )
    )
    respx.get(OPEN_METEO_FORECAST_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "current": {
                    "temperature_2m": temp_c,
                    "apparent_temperature": temp_c,
                    "relative_humidity_2m": 55.0,
                    "wind_speed_10m": 8.0,
                    "weather_code": 1,
                },
                "hourly": {"time": times, "temperature_2m": [temp_c] * 24},
            },
        )
    )


@respx.mock
async def test_chat_gatekeeper_zero_gemini_calls_for_greetings_and_offtopic() -> None:
    """Verify greetings and off-topic prompts skip Gemini with instant replies."""
    app.dependency_overrides[get_settings] = lambda: Settings(
        firestore_enabled=False,
        openaq_api_key="",
        gemini_api_key="fake-gemini-key",
        gemini_primary_model="test-primary-model",
        gemini_fallback_model="test-fallback-model",
        rate_limit_enabled=False,
    )
    _mock_open_meteo_ok()

    draft = _GeminiAssistantDraft(
        reply="Have your brother wear a fitted N95 mask or shift his run indoors.",
        suggested_plan=SavedAssistantPlan(
            title="Indoor cardio for brother",
            day_scope="today",
            time_window="6:00 PM – 6:45 PM",
            member_name="Rohan",
            action="Move the 6 PM run indoors or wear a fitted N95 mask.",
            trade_off="Shorter indoor session avoids evening smog.",
            direct_impact="Reduces inhaled fine particulate load.",
            location_name="Delhi",
        ),
        follow_up_prompts=[
            "Best walk time today?",
            "Compare today vs tomorrow",
        ],
    )
    mock_client = MagicMock()
    mock_client.aio.models.generate_content = AsyncMock(
        return_value=SimpleNamespace(text=draft.model_dump_json())
    )

    headers = {"X-Guest-ID": "guest-step18-gatekeeper-01"}
    transport = ASGITransport(app=app)
    with patch("app.services.assistant.genai.Client", return_value=mock_client):
        async with AsyncClient(
            transport=transport, base_url="http://testserver"
        ) as client:
            greeting_resp = await client.post(
                "/api/v1/assistant/chat",
                json={"message": "Hey, how are you?", "city": "Delhi"},
                headers=headers,
            )
            offtopic_resp = await client.post(
                "/api/v1/assistant/chat",
                json={"message": "Write a Python sorting function", "city": "Delhi"},
                headers=headers,
            )
            assert mock_client.aio.models.generate_content.await_count == 0

            domain_resp = await client.post(
                "/api/v1/assistant/chat",
                json={
                    "message": "Can my brother go for a run at 6 PM?",
                    "city": "Delhi",
                },
                headers=headers,
            )
            assert mock_client.aio.models.generate_content.await_count == 1

            followup_resp = await client.post(
                "/api/v1/assistant/chat",
                json={
                    "message": "What about 8 PM?",
                    "history": [
                        {
                            "role": "user",
                            "content": "Can my brother go for a run at 6 PM?",
                        },
                        {
                            "role": "assistant",
                            "content": "Avoid unmasked running at 6 PM.",
                        },
                    ],
                    "city": "Delhi",
                },
                headers=headers,
            )
            assert mock_client.aio.models.generate_content.await_count == 2

    assert greeting_resp.status_code == 200
    greeting_data = greeting_resp.json()
    assert "Delhi" in greeting_data["reply"]
    assert greeting_data["suggested_plan"] is None
    assert len(greeting_data["follow_up_prompts"]) == 3

    assert offtopic_resp.status_code == 200
    offtopic_data = offtopic_resp.json()
    assert "air quality" in offtopic_data["reply"].lower()
    assert offtopic_data["suggested_plan"] is None
    assert len(offtopic_data["follow_up_prompts"]) == 3

    assert domain_resp.status_code == 200
    assert domain_resp.json()["suggested_plan"] is not None
    assert followup_resp.status_code == 200


@respx.mock
async def test_geocoding_ranks_high_population_cities_above_villages() -> None:
    """Verify Gurugram, Haryana outranks tiny villages with the same name."""
    route = respx.get(OPEN_METEO_GEOCODE_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "results": [
                    {
                        "name": "Gurgaon",
                        "admin2": "Small District",
                        "admin1": "Madhya Pradesh",
                        "country": "India",
                        "latitude": 23.1,
                        "longitude": 77.1,
                        "population": 450,
                    },
                    {
                        "name": "Gurugram",
                        "admin2": "Gurugram",
                        "admin1": "Haryana",
                        "country": "India",
                        "latitude": 28.4595,
                        "longitude": 77.0266,
                        "population": 1153000,
                    },
                    {
                        "name": "Gurugram",
                        "admin2": "Village Block",
                        "admin1": "Rajasthan",
                        "country": "India",
                        "latitude": 26.2,
                        "longitude": 74.2,
                        "population": 120,
                    },
                ]
            },
        )
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        resp = await client.get(
            "/api/v1/locations/search",
            params={"q": "Gurgaon", "limit": 5},
        )

    assert resp.status_code == 200
    data = resp.json()
    assert len(data) == 3
    assert data[0]["name"] == "Gurugram"
    assert data[0]["admin1"] == "Haryana"
    assert int(route.calls[0].request.url.params["count"]) >= 15


@respx.mock
async def test_open_meteo_retry_stale_cache_and_sanitized_errors() -> None:
    """Verify retry on 503, stale cache fallback, and consumer-safe error copy."""
    times = ["2026-11-28T08:00", "2026-11-28T14:00"]
    aq_route = respx.get(OPEN_METEO_AQ_URL).mock(
        side_effect=[
            httpx.Response(503),
            httpx.Response(
                200,
                json={
                    "current": {"pm2_5": 88.0, "pm10": 130.0},
                    "hourly": {"time": times, "pm2_5": [95.0, 75.0]},
                },
            ),
        ]
    )
    weather_route = respx.get(OPEN_METEO_FORECAST_URL).mock(
        side_effect=[
            httpx.Response(503),
            httpx.Response(
                200,
                json={
                    "current": {
                        "temperature_2m": 21.0,
                        "apparent_temperature": 21.0,
                        "relative_humidity_2m": 50.0,
                        "wind_speed_10m": 9.0,
                        "weather_code": 1,
                    },
                    "hourly": {"time": times, "temperature_2m": [18.0, 23.0]},
                },
            ),
        ]
    )

    transport = ASGITransport(app=app)
    with patch("app.services.http_retry.asyncio.sleep", new=AsyncMock()):
        async with AsyncClient(
            transport=transport, base_url="http://testserver"
        ) as client:
            recovered_resp = await client.get(
                "/api/v1/conditions",
                params={"lat": 28.61, "lon": 77.21},
            )

            assert recovered_resp.status_code == 200
            assert recovered_resp.json()["pollutants"]["pm2_5"] == 88.0
            assert aq_route.call_count == 2
            assert weather_route.call_count == 2

            # Clear TTL cache only while preserving stale cache.
            from app.services import air_client, weather_client

            air_client._air_cache.clear()
            weather_client._weather_cache.clear()

            respx.get(OPEN_METEO_AQ_URL).mock(return_value=httpx.Response(503))
            respx.get(OPEN_METEO_FORECAST_URL).mock(return_value=httpx.Response(503))

            stale_resp = await client.get(
                "/api/v1/conditions",
                params={"lat": 28.61, "lon": 77.21},
            )
            assert stale_resp.status_code == 200
            assert stale_resp.json()["pollutants"]["pm2_5"] == 88.0

            # Unseen coordinate with full failure returns 502 with consumer-safe copy.
            fail_resp = await client.get(
                "/api/v1/conditions",
                params={"lat": 15.12, "lon": 73.98},
            )
            assert fail_resp.status_code == 502
            err_msg = fail_resp.json()["error"]["message"]
            assert err_msg == (
                "Unable to refresh live air and weather right now. "
                "Please try again in a moment."
            )
            for forbidden in ("Open-Meteo", "OpenAQ", "Nominatim"):
                assert forbidden not in err_msg


async def test_expanded_relationships_and_single_default_saved_place() -> None:
    """Verify expanded relationships persist and at most one place is default."""
    headers = {"X-Guest-ID": "guest-step18-rel-place-0001"}
    setup = UserSetup(
        display_name="Aarav",
        language="en",
        members=[
            HouseholdMember(
                id="m-bro",
                name="Rohan",
                relationship="brother",
                age_group="adult",
            ),
            HouseholdMember(
                id="m-sis",
                name="Meera",
                relationship="sister",
                age_group="adult",
            ),
            HouseholdMember(
                id="m-gp",
                name="Dada",
                relationship="grandparent",
                age_group="senior",
            ),
            HouseholdMember(
                id="m-fr",
                name="Dev",
                relationship="friend",
                age_group="adult",
            ),
            HouseholdMember(
                id="m-col",
                name="Neha",
                relationship="colleague",
                age_group="adult",
            ),
            HouseholdMember(
                id="m-cg",
                name="Sunita",
                relationship="caregiver",
                age_group="adult",
            ),
        ],
        saved_places=[
            SavedPlace(
                id="p1",
                label="Home",
                category="home",
                city="Delhi",
                lat=28.61,
                lon=77.20,
                is_default=True,
            ),
            SavedPlace(
                id="p2",
                label="Office",
                category="office",
                city="Gurugram",
                lat=28.45,
                lon=77.02,
                is_default=True,
            ),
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
        saved_setup = put_resp.json()["setup"]
        assert [m["relationship"] for m in saved_setup["members"]] == [
            "brother",
            "sister",
            "grandparent",
            "friend",
            "colleague",
            "caregiver",
        ]
        assert sum(1 for p in saved_setup["saved_places"] if p["is_default"]) == 1

        # Marking second place as default clears is_default on the first.
        update_resp = await client.put(
            "/api/v1/account/places/p2",
            json={
                "label": "Office",
                "category": "office",
                "city": "Gurugram",
                "lat": 28.45,
                "lon": 77.02,
                "is_default": True,
            },
            headers=headers,
        )
        assert update_resp.status_code == 200
        places = update_resp.json()
        by_id = {p["id"]: p for p in places}
        assert by_id["p1"]["is_default"] is False
        assert by_id["p2"]["is_default"] is True


def test_verdict_grammar_uses_pm25_at_never_is() -> None:
    """Verify evaluate_quick_verdict formats 'with PM2.5 at' cleanly."""
    conditions = ConditionsResponse(
        location=LocationInfo(name="Pune", lat=18.52, lon=73.85, country="India"),
        pollutants=PollutantReadings(pm2_5=72.0, pm10=110.0),
        naqi=NaqiResult(
            index=140,
            category="Moderately Polluted",
            dominant_pollutant="pm2_5",
            sub_indices={"pm2_5": 140},
            who_pm25_multiple=4.8,
        ),
        weather=WeatherSnapshot(
            temp_c=23.0,
            feels_like_c=23.0,
            humidity_pct=50.0,
            wind_kph=10.0,
            is_cold_wave=False,
        ),
        hourly_window=HourlyWindow(hourly_pm25_24h=[]),
        safety=SafetyFlags(
            mask_tier="optional_sensitive",
            cloth_mask_ineffective=True,
            ventilation_window="2:00 PM - 4:00 PM",
            ventilation_guidance="Ventilate briefly.",
            cold_alert="none",
            co_heating_warning=False,
            co_safety_notes=[],
            myth_flags=[],
            emergency_numbers=[],
        ),
        data_sources=["open_meteo_air_quality (modelled_estimate)"],
        fetched_at="2026-11-28T10:00:00+00:00",
        is_fallback=True,
    )

    verdict = evaluate_quick_verdict(activity="go_for_run", conditions=conditions)
    assert "with PM2.5 at 72 µg/m³" in verdict.reason
    assert "with PM2.5 is" not in verdict.reason
