"""Tests for Pass A: Gemini quota protection, intent-aware chat, and middleware."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import respx
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings, get_settings
from app.main import app
from app.schemas.assistant import SavedAssistantPlan
from app.services.air_client import OPEN_METEO_AQ_URL
from app.services.assistant import _GeminiAssistantDraft
from app.services.weather_client import OPEN_METEO_FORECAST_URL


def _mock_open_meteo(
    *,
    pm25: float = 115.0,
    pm10: float = 240.0,
    no2: float = 52.0,
    temp_c: float = 28.0,
    wind_kph: float = 4.0,
) -> None:
    """Register mocked Open-Meteo AQ and Forecast endpoints."""
    respx.get(OPEN_METEO_AQ_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "current": {
                    "pm2_5": pm25,
                    "pm10": pm10,
                    "nitrogen_dioxide": no2,
                },
                "hourly": {
                    "time": [
                        "2026-12-02T07:00",
                        "2026-12-02T11:00",
                        "2026-12-02T15:00",
                        "2026-12-02T19:00",
                    ],
                    "pm2_5": [pm25 + 20, pm25, max(20.0, pm25 - 40), pm25 + 10],
                },
            },
        )
    )
    respx.get(OPEN_METEO_FORECAST_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "current": {
                    "temperature_2m": temp_c,
                    "apparent_temperature": temp_c + 1.0,
                    "relative_humidity_2m": 62.0,
                    "wind_speed_10m": wind_kph,
                    "wind_direction_10m": 180.0,
                },
                "hourly": {
                    "time": [
                        "2026-12-02T07:00",
                        "2026-12-02T11:00",
                        "2026-12-02T15:00",
                        "2026-12-02T19:00",
                    ],
                    "temperature_2m": [temp_c - 2, temp_c, temp_c + 2, temp_c - 1],
                    "wind_speed_10m": [wind_kph, wind_kph + 2, wind_kph + 5, wind_kph],
                },
            },
        )
    )


@respx.mock
async def test_plan_skips_gemini_by_default_when_plan_use_llm_false() -> None:
    """Verify POST /api/v1/plan uses deterministic engine when plan_use_llm=False."""
    app.dependency_overrides[get_settings] = lambda: Settings(
        firestore_enabled=False,
        openaq_api_key="",
        gemini_api_key="fake-gemini-key",
        gemini_primary_model="test-primary-model",
        plan_use_llm=False,
        rate_limit_enabled=False,
    )
    _mock_open_meteo()

    mock_client = MagicMock()
    mock_client.aio.models.generate_content = AsyncMock()

    with patch("app.services.planner.genai.Client", return_value=mock_client):
        transport = ASGITransport(app=app)
        async with AsyncClient(
            transport=transport, base_url="http://testserver"
        ) as client:
            resp = await client.post(
                "/api/v1/plan",
                json={"city": "Delhi", "persona": "general"},
            )

    assert resp.status_code == 200
    data = resp.json()
    assert data["is_ai_fallback"] is True
    assert mock_client.aio.models.generate_content.await_count == 0


@respx.mock
async def test_assistant_intent_routing_and_optional_plan_adjustment() -> None:
    """Verify non-scheduling intents return suggested_plan=None and fallback."""
    app.dependency_overrides[get_settings] = lambda: Settings(
        firestore_enabled=False,
        openaq_api_key="",
        gemini_api_key="",
        rate_limit_enabled=False,
    )
    _mock_open_meteo(pm25=90.0, pm10=210.0, no2=48.0, temp_c=30.0, wind_kph=4.0)

    headers = {"X-Guest-ID": "guest-pass-a-intent-0001"}
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        sources_resp = await client.post(
            "/api/v1/assistant/chat",
            json={
                "message": (
                    "I didn't ask for the best time, what kind of "
                    "pollution dust is here?"
                ),
                "city": "Delhi",
                "history": [
                    {"role": "user", "content": "Best walk time today?"},
                    {"role": "assistant", "content": "Cleanest window is 3:00 PM."},
                ],
            },
            headers=headers,
        )
        trip_resp = await client.post(
            "/api/v1/assistant/chat",
            json={
                "message": "Going to town on a bike ride right now, any tips?",
                "city": "Delhi",
            },
            headers=headers,
        )
        indoor_resp = await client.post(
            "/api/v1/assistant/chat",
            json={
                "message": "Should I open my windows or run the purifier?",
                "city": "Delhi",
            },
            headers=headers,
        )
        schedule_resp = await client.post(
            "/api/v1/assistant/chat",
            json={
                "message": "When is the best time for a walk today?",
                "city": "Delhi",
            },
            headers=headers,
        )

    assert sources_resp.status_code == 200
    sources_data = sources_resp.json()
    assert sources_data["suggested_plan"] is None
    assert sources_data["response_source"] == "fallback"
    assert "pm10" in sources_data["reply"].lower()
    assert "ambient sensors" in sources_data["reply"].lower()
    assert "waking window" not in sources_data["reply"].lower()

    assert trip_resp.status_code == 200
    trip_data = trip_resp.json()
    assert trip_data["suggested_plan"] is None
    assert trip_data["response_source"] == "fallback"
    assert "right now" in trip_data["reply"].lower()

    assert indoor_resp.status_code == 200
    indoor_data = indoor_resp.json()
    assert indoor_data["suggested_plan"] is None
    assert indoor_data["response_source"] == "fallback"
    assert "windows" in indoor_data["reply"].lower()

    assert schedule_resp.status_code == 200
    schedule_data = schedule_resp.json()
    assert schedule_data["suggested_plan"] is not None
    assert schedule_data["response_source"] == "fallback"
    assert "waking window" not in schedule_data["reply"].lower()


@respx.mock
async def test_assistant_suppresses_plan_card_and_applies_429_cooldown() -> None:
    """Verify 429 cooldown skips rate-limited model and non-schedule omits card."""
    app.dependency_overrides[get_settings] = lambda: Settings(
        firestore_enabled=False,
        openaq_api_key="",
        gemini_api_key="fake-gemini-key",
        gemini_primary_model="primary-429-model",
        gemini_fallback_model="secondary-ok-model",
        rate_limit_enabled=False,
    )
    _mock_open_meteo()

    draft = _GeminiAssistantDraft(
        reply="Coarse road dust and traffic exhaust are elevated right now.",
        suggested_plan=SavedAssistantPlan(
            title="Should be omitted",
            day_scope="today",
            time_window="3:00 PM – 4:00 PM",
            action="Wear an N95 mask.",
            direct_impact="Cuts dust intake.",
        ),
        follow_up_prompts=["Should I wear an N95?", "Air out rooms?"],
    )

    called_models: list[str] = []

    async def _fake_generate(*, model: str, **_: object) -> SimpleNamespace:
        called_models.append(model)
        if model == "primary-429-model":
            raise RuntimeError("429 RESOURCE_EXHAUSTED quota exceeded")
        return SimpleNamespace(text=draft.model_dump_json())

    mock_client = MagicMock()
    mock_client.aio.models.generate_content = AsyncMock(side_effect=_fake_generate)

    headers = {"X-Guest-ID": "guest-pass-a-cooldown-0001"}
    with patch("app.services.assistant.genai.Client", return_value=mock_client):
        transport = ASGITransport(app=app)
        async with AsyncClient(
            transport=transport, base_url="http://testserver"
        ) as client:
            first_resp = await client.post(
                "/api/v1/assistant/chat",
                json={
                    "message": "What kind of dust pollution is here?",
                    "city": "Delhi",
                },
                headers=headers,
            )
            second_resp = await client.post(
                "/api/v1/assistant/chat",
                json={"message": "Why is traffic smoke bad today?", "city": "Delhi"},
                headers=headers,
            )

    assert first_resp.status_code == 200
    assert first_resp.json()["suggested_plan"] is None
    assert first_resp.json()["response_source"] == "llm"

    assert second_resp.status_code == 200
    # First call hit primary (429) then secondary; second skipped primary via cooldown.
    assert called_models == [
        "primary-429-model",
        "secondary-ok-model",
        "secondary-ok-model",
    ]


async def test_middleware_rate_limit_disabled_never_errors() -> None:
    """Verify rate_limit_enabled=False handles repeated requests cleanly."""
    app.dependency_overrides[get_settings] = lambda: Settings(
        rate_limit_enabled=False,
        rate_limit_assistant_per_min=1,
        rate_limit_default_per_min=1,
    )
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        for _ in range(4):
            resp = await client.get("/api/v1/auth/config")
            assert resp.status_code == 200
            assert "X-Request-ID" in resp.headers
