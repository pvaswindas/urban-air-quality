"""Unit and API tests for Build Step 16 grounded assistant chat and saved plans."""

import re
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
    HouseholdMember,
    LifestyleSetup,
    MemberRoutine,
    SavedPlace,
    UserSetup,
)
from app.schemas.assistant import SavedAssistantPlan
from app.services.air_client import OPEN_METEO_AQ_URL, clear_air_cache
from app.services.assistant import _GeminiAssistantDraft
from app.services.memory_store import clear_memory_store_cache
from app.services.weather_client import OPEN_METEO_FORECAST_URL, clear_weather_cache


@pytest.fixture(autouse=True)
def _reset_caches_and_overrides() -> Iterator[None]:
    """Reset TTL caches, MemoryStore, and dependency overrides per test."""
    clear_air_cache()
    clear_weather_cache()
    clear_memory_store_cache()
    app.dependency_overrides[get_settings] = lambda: Settings(
        firestore_enabled=False,
        openaq_api_key="",
        gemini_api_key="",
        firebase_project_id="vayusaathi-test",
    )
    yield
    app.dependency_overrides.clear()
    clear_air_cache()
    clear_weather_cache()
    clear_memory_store_cache()


def _mock_48h_open_meteo(pm25: float = 115.0) -> None:
    """Mock 48-hour Open-Meteo air quality and weather endpoints."""
    times: list[str] = []
    aq_values: list[float] = []
    temps: list[float] = []
    for hour in range(24):
        times.append(f"2026-11-27T{hour:02d}:00")
        aq_values.append(65.0 if hour in (13, 14, 15) else pm25)
        temps.append(21.0 if 12 <= hour <= 16 else 14.0)
    for hour in range(24):
        times.append(f"2026-11-28T{hour:02d}:00")
        aq_values.append(95.0 if hour in (13, 14, 15) else pm25 + 25.0)
        temps.append(20.0 if 12 <= hour <= 16 else 13.0)

    respx.get(OPEN_METEO_AQ_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "current": {
                    "pm2_5": pm25,
                    "pm10": 175.0,
                    "nitrogen_dioxide": 48.0,
                    "sulphur_dioxide": 10.0,
                    "carbon_monoxide": 1200.0,
                    "ozone": 38.0,
                },
                "hourly": {"time": times, "pm2_5": aq_values},
            },
        )
    )
    respx.get(OPEN_METEO_FORECAST_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "current": {
                    "temperature_2m": 18.0,
                    "apparent_temperature": 17.0,
                    "relative_humidity_2m": 60.0,
                    "wind_speed_10m": 7.0,
                    "weather_code": 2,
                },
                "hourly": {"time": times, "temperature_2m": temps},
            },
        )
    )


def _sample_family_setup() -> UserSetup:
    """Return a realistic family UserSetup with weekday/weekend routines."""
    return UserSetup(
        display_name="Aarav",
        members=[
            HouseholdMember(
                id="m-1",
                name="Aarav",
                relationship="self",
                age_group="adult",
                conditions=["none"],
                commute_mode="car_ac",
                routines=[
                    MemberRoutine(
                        id="r-1",
                        name="Evening gym",
                        day_type="weekday",
                        preferred_time="19:00",
                        outdoor=False,
                    )
                ],
            ),
            HouseholdMember(
                id="m-2",
                name="Riya",
                relationship="child",
                age_group="child",
                conditions=["asthma"],
                commute_mode="school_bus",
                routines=[
                    MemberRoutine(
                        id="r-2",
                        name="After-school play",
                        day_type="weekday",
                        preferred_time="16:00",
                        outdoor=True,
                    )
                ],
            ),
        ],
        lifestyle=LifestyleSetup(living_setup="family"),
        saved_places=[
            SavedPlace(
                id="place-home",
                label="Home",
                category="home",
                city="Delhi",
                lat=28.6139,
                lon=77.2090,
            )
        ],
    )


@respx.mock
async def test_assistant_chat_gemini_and_guardrails() -> None:
    """Verify /assistant/chat uses Gemini output and enforces ISO & mask guardrails."""
    app.dependency_overrides[get_settings] = lambda: Settings(
        firestore_enabled=False,
        openaq_api_key="",
        gemini_api_key="fake-gemini-key",
        gemini_primary_model="test-primary-model",
        gemini_fallback_model="test-fallback-model",
    )
    _mock_48h_open_meteo(pm25=120.0)  # NAQI > 200 (Poor/Very Poor)

    draft = _GeminiAssistantDraft(
        reply="Move outdoor play after 2026-11-27T14:00 when dust dips slightly.",
        suggested_plan=SavedAssistantPlan(
            title="Shift evening run",
            day_scope="today",
            time_window="2026-11-27T14:00 - 2026-11-27T15:00",
            member_name="Riya",
            action="Go for an unmasked outdoor run in the park.",
            trade_off="May overlap slightly with homework time.",
            direct_impact="Reduces peak evening PM2.5 exposure.",
            location_name="Delhi",
        ),
        follow_up_prompts=[
            "Compare today vs tomorrow",
            "Indoor play backup?",
        ],
    )

    mock_client = MagicMock()
    mock_client.aio.models.generate_content = AsyncMock(
        return_value=SimpleNamespace(text=draft.model_dump_json())
    )

    headers = {"X-Guest-ID": "guest-step16-gemini-0001"}
    transport = ASGITransport(app=app)
    with patch("app.services.assistant.genai.Client", return_value=mock_client):
        async with AsyncClient(
            transport=transport, base_url="http://testserver"
        ) as client:
            await client.put(
                "/api/v1/account/setup",
                json=_sample_family_setup().model_dump(),
                headers=headers,
            )
            resp = await client.post(
                "/api/v1/assistant/chat",
                json={
                    "message": "Can Riya play outside at 4 PM?",
                    "history": [
                        {"role": "user", "content": "How is the air today?"},
                        {"role": "assistant", "content": "It is Poor today."},
                    ],
                    "day_type": "weekday",
                    "language": "en",
                },
                headers=headers,
            )

    assert resp.status_code == 200
    data = resp.json()
    assert not re.search(r"\b202\d-\d{2}-\d{2}T", data["reply"])
    assert "2:00 PM" in data["reply"]
    plan = data["suggested_plan"]
    assert plan is not None
    assert not re.search(r"\b202\d-\d{2}-\d{2}T", plan["time_window"])
    assert "N95" in plan["action"] or "indoor" in plan["action"].lower()
    assert len(data["follow_up_prompts"]) >= 2


@respx.mock
async def test_assistant_chat_deterministic_fallback_and_saved_location() -> None:
    """Verify deterministic fallback resolves saved home location and member context."""
    _mock_48h_open_meteo(pm25=115.0)
    headers = {"X-Guest-ID": "guest-step16-fallback-0001"}
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        await client.put(
            "/api/v1/account/setup",
            json=_sample_family_setup().model_dump(),
            headers=headers,
        )
        resp = await client.post(
            "/api/v1/assistant/chat",
            json={
                "message": "What should Riya do for outdoor play today?",
                "day_type": "weekday",
                "language": "en",
            },
            headers=headers,
        )

    assert resp.status_code == 200
    data = resp.json()
    assert not re.search(r"\b202\d-\d{2}-\d{2}T", data["reply"])
    plan = data["suggested_plan"]
    assert plan is not None
    assert plan["member_name"] == "Riya"
    assert plan["day_scope"] == "today"
    assert not re.search(r"\b202\d-\d{2}-\d{2}T", plan["time_window"])
    assert len(data["follow_up_prompts"]) >= 2


async def test_saved_plans_crud_cap_and_404() -> None:
    """Verify GET/POST/DELETE /account/saved-plans, max-12 cap, and 404 handling."""
    headers = {"X-Guest-ID": "guest-step16-crud-000001"}
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        empty_resp = await client.get("/api/v1/account/saved-plans", headers=headers)
        assert empty_resp.status_code == 200
        assert empty_resp.json() == []

        latest_plans: list[dict[str, object]] = []
        for idx in range(14):
            post_resp = await client.post(
                "/api/v1/account/saved-plans",
                json={
                    "title": f"Plan {idx}",
                    "day_scope": "tomorrow" if idx % 2 else "today",
                    "time_window": "1:00 PM - 2:00 PM",
                    "member_name": "Riya",
                    "action": f"Action number {idx}",
                    "trade_off": "Shorter outdoor break.",
                    "direct_impact": "Lowers dust inhalation.",
                    "location_name": "Delhi",
                },
                headers=headers,
            )
            assert post_resp.status_code == 200
            latest_plans = post_resp.json()

        list_resp = await client.get("/api/v1/account/saved-plans", headers=headers)
        assert list_resp.status_code == 200
        plans = list_resp.json()
        assert len(plans) == 12
        assert plans[0]["title"] == "Plan 13"
        assert latest_plans == plans

        delete_id = str(plans[0]["id"])
        delete_resp = await client.delete(
            f"/api/v1/account/saved-plans/{delete_id}",
            headers=headers,
        )
        assert delete_resp.status_code == 200
        remaining = delete_resp.json()
        assert len(remaining) == 11
        assert all(item["id"] != delete_id for item in remaining)

        missing_resp = await client.delete(
            "/api/v1/account/saved-plans/does-not-exist",
            headers=headers,
        )
        assert missing_resp.status_code == 404


async def test_guest_migration_preserves_saved_assistant_plans() -> None:
    """Verify guest-to-Google migration copies saved assistant plans."""
    guest_id = "guest-step16-migrate-0001"
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        save_resp = await client.post(
            "/api/v1/account/saved-plans",
            json={
                "title": "Shift morning walk",
                "day_scope": "tomorrow",
                "time_window": "1:30 PM - 2:15 PM",
                "action": "Walk midday instead of early morning smog.",
                "trade_off": "Warmer midday sun.",
                "direct_impact": "Cuts peak particulate exposure.",
                "location_name": "Delhi",
            },
            headers={"X-Guest-ID": guest_id},
        )
        assert save_resp.status_code == 200

        with patch(
            "app.core.auth._verify_firebase_token",
            return_value={"sub": "google_uid_step16", "name": "Test User"},
        ):
            mig_resp = await client.post(
                "/api/v1/account/migrate-guest",
                json={"guest_id": guest_id},
                headers={"Authorization": "Bearer valid-jwt"},
            )
            assert mig_resp.status_code == 200

            google_plans = await client.get(
                "/api/v1/account/saved-plans",
                headers={"Authorization": "Bearer valid-jwt"},
            )

    assert google_plans.status_code == 200
    items = google_plans.json()
    assert len(items) == 1
    assert items[0]["title"] == "Shift morning walk"
    assert items[0]["day_scope"] == "tomorrow"
