"""API tests for POST /api/v1/plan with mocked Gemini and respx HTTP mocks."""

from collections.abc import Iterator
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
import respx
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings, get_settings
from app.main import app
from app.schemas.plan import GeminiPlanDraft, RoutineBlock
from app.services.air_client import OPEN_METEO_AQ_URL, clear_air_cache
from app.services.memory_store import clear_memory_store_cache
from app.services.weather_client import OPEN_METEO_FORECAST_URL, clear_weather_cache


@pytest.fixture(autouse=True)
def _reset_caches_and_overrides() -> Iterator[None]:
    """Clear TTL caches and dependency overrides around each test."""
    clear_air_cache()
    clear_weather_cache()
    clear_memory_store_cache()
    yield
    app.dependency_overrides.clear()
    clear_air_cache()
    clear_weather_cache()
    clear_memory_store_cache()


def _mock_aq_and_weather(pm25: float = 180.0, temp_c: float = 12.0) -> None:
    """Register respx mocks for Open-Meteo Air Quality and Weather."""
    respx.get(OPEN_METEO_AQ_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "current": {
                    "pm2_5": pm25,
                    "pm10": 240.0,
                    "nitrogen_dioxide": 55.0,
                    "sulphur_dioxide": 14.0,
                    "carbon_monoxide": 1600.0,
                    "ozone": 35.0,
                },
                "hourly": {
                    "time": [
                        "2026-11-26T08:00",
                        "2026-11-26T09:00",
                        "2026-11-26T14:00",
                        "2026-11-26T15:00",
                    ],
                    "pm2_5": [220.0, 240.0, 95.0, 85.0],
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
                    "apparent_temperature": temp_c - 3.0,
                    "relative_humidity_2m": 72.0,
                    "wind_speed_10m": 6.0,
                    "weather_code": 3,
                },
                "hourly": {
                    "time": [
                        "2026-11-26T08:00",
                        "2026-11-26T09:00",
                        "2026-11-26T14:00",
                        "2026-11-26T15:00",
                    ],
                    "temperature_2m": [9.0, 10.0, 18.0, 19.0],
                },
            },
        )
    )


@respx.mock
async def test_plan_uses_gemini_structured_output_when_available() -> None:
    """Verify POST /api/v1/plan returns Gemini-grounded structured output."""
    app.dependency_overrides[get_settings] = lambda: Settings(
        gemini_api_key="fake-gemini-key",
        gemini_primary_model="test-primary-model",
        gemini_fallback_model="test-fallback-model",
        plan_use_llm=True,
        openaq_api_key="",
    )
    _mock_aq_and_weather(pm25=180.0, temp_c=19.0)

    draft = GeminiPlanDraft(
        summary="Delhi has Very Poor air today. Limit outdoor exertion.",
        routine_blocks=[
            RoutineBlock(
                time_label="08:00 - 09:00",
                activity="Morning commute",
                risk_level="severe",
                action="Wear a fitted N95 mask and avoid brisk walking.",
                mask_required=False,  # Guardrail should flip to True when n95_mandatory
            )
        ],
        indoor_actions=["Run kitchen exhaust while cooking."],
        myth_busters=["Cloth masks do not filter PM2.5."],
        emergency_triggers=["Seek care for chest tightness."],
    )

    mock_client = MagicMock()
    mock_client.aio.models.generate_content = AsyncMock(
        return_value=SimpleNamespace(text=draft.model_dump_json())
    )

    with patch("app.services.planner.genai.Client", return_value=mock_client):
        transport = ASGITransport(app=app)
        async with AsyncClient(
            transport=transport, base_url="http://testserver"
        ) as client:
            response = await client.post(
                "/api/v1/plan",
                json={
                    "city": "Delhi",
                    "persona": "asthma_respiratory",
                    "activities": ["Office commute"],
                    "indoor_heating": "electric_heater",
                    "has_air_purifier": True,
                    "language": "en",
                },
            )

    assert response.status_code == 200
    data = response.json()
    assert data["model_used"] == "grounded-ai"
    assert data["is_ai_fallback"] is False
    assert data["conditions"]["location"]["name"] == "Delhi"
    assert data["routine_blocks"][0]["mask_required"] is True
    assert "Not medical advice" in data["disclaimer"]


@respx.mock
async def test_plan_falls_back_to_secondary_gemini_model_on_primary_failure() -> None:
    """Verify primary model failure falls back to GEMINI_FALLBACK_MODEL."""
    app.dependency_overrides[get_settings] = lambda: Settings(
        gemini_api_key="fake-gemini-key",
        gemini_primary_model="test-primary-model",
        gemini_fallback_model="test-fallback-model",
        plan_use_llm=True,
        openaq_api_key="",
    )
    _mock_aq_and_weather(pm25=110.0, temp_c=20.0)

    draft = GeminiPlanDraft(
        summary="Mumbai air is Poor today. Use an N95 outdoors.",
        routine_blocks=[
            RoutineBlock(
                time_label="08:00 - 09:00",
                activity="Morning run",
                risk_level="high",
                action="Move workout indoors.",
                mask_required=True,
            )
        ],
        indoor_actions=["Keep windows closed during peak traffic."],
        myth_busters=[],
        emergency_triggers=[],
    )

    mock_client = MagicMock()
    mock_client.aio.models.generate_content = AsyncMock(
        side_effect=[
            RuntimeError("429 Primary quota exceeded"),
            SimpleNamespace(text=draft.model_dump_json()),
        ]
    )

    with patch("app.services.planner.genai.Client", return_value=mock_client):
        transport = ASGITransport(app=app)
        async with AsyncClient(
            transport=transport, base_url="http://testserver"
        ) as client:
            response = await client.post(
                "/api/v1/plan",
                json={"city": "Mumbai", "persona": "runner_athlete"},
            )

    assert response.status_code == 200
    data = response.json()
    assert data["model_used"] == "grounded-ai"
    assert data["is_ai_fallback"] is False
    assert mock_client.aio.models.generate_content.await_count == 2
    first_call_model = mock_client.aio.models.generate_content.call_args_list[0].kwargs[
        "model"
    ]
    second_call_model = mock_client.aio.models.generate_content.call_args_list[
        1
    ].kwargs["model"]
    assert first_call_model == "test-primary-model"
    assert second_call_model == "test-fallback-model"


@respx.mock
async def test_plan_falls_back_gracefully_on_gemini_error() -> None:
    """Verify all Gemini model failures fall back to deterministic-fallback."""
    app.dependency_overrides[get_settings] = lambda: Settings(
        gemini_api_key="fake-gemini-key",
        gemini_primary_model="test-primary-model",
        gemini_fallback_model="test-fallback-model",
        plan_use_llm=True,
        openaq_api_key="",
    )
    _mock_aq_and_weather(pm25=110.0, temp_c=20.0)

    mock_client = MagicMock()
    mock_client.aio.models.generate_content = AsyncMock(
        side_effect=RuntimeError("429 Quota exceeded")
    )

    with patch("app.services.planner.genai.Client", return_value=mock_client):
        transport = ASGITransport(app=app)
        async with AsyncClient(
            transport=transport, base_url="http://testserver"
        ) as client:
            response = await client.post(
                "/api/v1/plan",
                json={"city": "Mumbai", "persona": "runner_athlete"},
            )

    assert response.status_code == 200
    data = response.json()
    assert data["model_used"] == "deterministic-fallback"
    assert data["is_ai_fallback"] is True
    assert len(data["routine_blocks"]) >= 1
    assert "Not medical advice" in data["disclaimer"]


@respx.mock
async def test_plan_preserves_co_warning_for_angithi_and_cold_weather() -> None:
    """Verify angithi_charcoal + cold weather preserves CO warnings and 112/108."""
    app.dependency_overrides[get_settings] = lambda: Settings(
        gemini_api_key="fake-gemini-key",
        gemini_primary_model="test-primary-model",
        gemini_fallback_model="",
        openaq_api_key="",
    )
    _mock_aq_and_weather(pm25=25.0, temp_c=8.0)

    # Simulate Gemini omitting CO warning; post-guardrail must inject it.
    draft = GeminiPlanDraft(
        summary="Shimla air is clean but cold today.",
        routine_blocks=[
            RoutineBlock(
                time_label="14:00 - 15:00",
                activity="Afternoon walk",
                risk_level="low",
                action="Wear warm layers.",
                mask_required=False,
            )
        ],
        indoor_actions=["Keep living room warm."],
        myth_busters=[],
        emergency_triggers=[],
    )
    mock_client = MagicMock()
    mock_client.aio.models.generate_content = AsyncMock(
        return_value=SimpleNamespace(text=draft.model_dump_json())
    )

    with patch("app.services.planner.genai.Client", return_value=mock_client):
        transport = ASGITransport(app=app)
        async with AsyncClient(
            transport=transport, base_url="http://testserver"
        ) as client:
            response = await client.post(
                "/api/v1/plan",
                json={
                    "city": "Shimla",
                    "persona": "elderly",
                    "indoor_heating": "angithi_charcoal",
                    "language": "hinglish",
                },
            )

    assert response.status_code == 200
    data = response.json()
    assert data["conditions"]["safety"]["co_heating_warning"] is True
    assert any("angithi" in item.lower() for item in data["indoor_actions"])
    assert any("112" in item for item in data["emergency_triggers"])


async def test_plan_returns_422_for_missing_location() -> None:
    """Verify POST /api/v1/plan returns 422 JSON error when location is missing."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.post(
            "/api/v1/plan",
            json={"persona": "general"},
        )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"


@respx.mock
async def test_plan_injects_seven_day_memory_context_when_user_id_provided() -> None:
    """Verify POST /api/v1/plan includes 7-day memory context in Gemini prompt."""
    app.dependency_overrides[get_settings] = lambda: Settings(
        gemini_api_key="fake-gemini-key",
        gemini_primary_model="test-primary-model",
        gemini_fallback_model="test-fallback-model",
        plan_use_llm=True,
        openaq_api_key="",
        firestore_enabled=False,
    )
    _mock_aq_and_weather(pm25=160.0, temp_c=16.0)

    draft = GeminiPlanDraft(
        summary="Prioritize indoor recovery after recent cough symptoms.",
        routine_blocks=[
            RoutineBlock(
                time_label="14:00 - 15:00",
                activity="Short errand",
                risk_level="high",
                action="Wear N95 and keep outdoor time brief.",
                mask_required=True,
            )
        ],
        indoor_actions=["Run HEPA purifier."],
        myth_busters=[],
        emergency_triggers=[],
    )
    mock_client = MagicMock()
    mock_client.aio.models.generate_content = AsyncMock(
        return_value=SimpleNamespace(text=draft.model_dump_json())
    )

    guest_id = "user_memory_plan_1234567890ab"
    guest_headers = {"X-Guest-ID": guest_id}
    user_id = f"guest_{guest_id}"
    with patch("app.services.planner.genai.Client", return_value=mock_client):
        transport = ASGITransport(app=app)
        async with AsyncClient(
            transport=transport, base_url="http://testserver"
        ) as client:
            await client.post(
                f"/api/v1/memory/{user_id}/checkin",
                json={
                    "city": "Delhi",
                    "naqi": 350,
                    "pm2_5": 185.0,
                    "outdoor_minutes": 50,
                    "wore_n95": True,
                    "symptoms": ["cough"],
                },
                headers=guest_headers,
            )
            plan_resp = await client.post(
                "/api/v1/plan",
                json={"city": "Delhi", "persona": "general"},
                headers=guest_headers,
            )

    assert plan_resp.status_code == 200
    data = plan_resp.json()
    assert any("doctor" in item.lower() for item in data["indoor_actions"])
    prompt_arg = mock_client.aio.models.generate_content.call_args.kwargs["contents"]
    assert "SEVEN_DAY_MEMORY" in prompt_arg
    assert "cough" in prompt_arg
