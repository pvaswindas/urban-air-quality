"""Security regression tests for Build Step 20 hardening."""

from collections.abc import Iterator
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
import respx
from httpx import ASGITransport, AsyncClient
from starlette.requests import Request

from app.core.auth import get_current_actor
from app.core.config import Settings, get_settings
from app.core.rate_limit import extract_client_ip, reset_rate_limiter
from app.main import app
from app.schemas.account import HouseholdMember, SavedPlace, UserSetup
from app.schemas.assistant import SavedAssistantPlan
from app.schemas.plan import GeminiPlanDraft, RoutineBlock
from app.services.air_client import OPEN_METEO_AQ_URL, clear_air_cache
from app.services.assistant import _GeminiAssistantDraft
from app.services.http_retry import MAX_RESPONSE_BYTES, read_bounded_json
from app.services.memory_store import clear_memory_store_cache
from app.services.weather_client import OPEN_METEO_FORECAST_URL, clear_weather_cache


@pytest.fixture(autouse=True)
def _reset_security_test_state() -> Iterator[None]:
    """Reset caches, rate limiter, and dependency overrides around each test."""
    reset_rate_limiter()
    clear_air_cache()
    clear_weather_cache()
    clear_memory_store_cache()
    app.dependency_overrides[get_settings] = lambda: Settings(
        firestore_enabled=False,
        openaq_api_key="",
        gemini_api_key="",
        firebase_project_id="vayusaathi-test",
        rate_limit_enabled=False,
    )
    yield
    app.dependency_overrides.clear()
    reset_rate_limiter()
    clear_air_cache()
    clear_weather_cache()
    clear_memory_store_cache()


def _mock_open_meteo(pm25: float = 110.0, temp_c: float = 20.0) -> None:
    """Register healthy Open-Meteo AQ and weather responses."""
    times = ["2026-11-29T08:00", "2026-11-29T14:00"]
    respx.get(OPEN_METEO_AQ_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "current": {"pm2_5": pm25, "pm10": 150.0},
                "hourly": {"time": times, "pm2_5": [pm25, 75.0]},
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
                },
                "hourly": {"time": times, "temperature_2m": [temp_c, temp_c + 2.0]},
            },
        )
    )


async def test_memory_endpoints_enforce_auth_and_prevent_idor() -> None:
    """Verify /memory/{user_id} rejects unauthenticated (401) and cross-user (403)."""
    victim_guest = "guest-victim-1234567890abcdef"
    victim_key = f"guest_{victim_guest}"
    attacker_guest = "guest-attacker-1234567890abcd"
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        # Victim creates profile.
        create_resp = await client.put(
            f"/api/v1/memory/{victim_key}/profile",
            json={"home_city": "Delhi", "persona": "asthma_respiratory"},
            headers={"X-Guest-ID": victim_guest},
        )
        assert create_resp.status_code == 200
        assert create_resp.headers["Cache-Control"] == "no-store"

        # Unauthenticated access -> 401.
        assert (await client.get(f"/api/v1/memory/{victim_key}")).status_code == 401
        assert (
            await client.put(
                f"/api/v1/memory/{victim_key}/profile",
                json={"home_city": "Mumbai", "persona": "general"},
            )
        ).status_code == 401
        assert (
            await client.post(
                f"/api/v1/memory/{victim_key}/checkin",
                json={
                    "city": "Delhi",
                    "naqi": 250,
                    "pm2_5": 100.0,
                    "outdoor_minutes": 30,
                    "wore_n95": True,
                    "symptoms": ["cough"],
                },
            )
        ).status_code == 401

        # Cross-guest IDOR -> 403.
        attacker_headers = {"X-Guest-ID": attacker_guest}
        assert (
            await client.get(f"/api/v1/memory/{victim_key}", headers=attacker_headers)
        ).status_code == 403
        assert (
            await client.put(
                f"/api/v1/memory/{victim_key}/profile",
                json={"home_city": "Mumbai", "persona": "general"},
                headers=attacker_headers,
            )
        ).status_code == 403
        assert (
            await client.post(
                f"/api/v1/memory/{victim_key}/checkin",
                json={
                    "city": "Delhi",
                    "naqi": 250,
                    "pm2_5": 100.0,
                    "outdoor_minutes": 30,
                    "wore_n95": True,
                    "symptoms": ["cough"],
                },
                headers=attacker_headers,
            )
        ).status_code == 403

        # Authenticated user cannot access another UID or victim guest key -> 403.
        with patch(
            "app.core.auth._verify_firebase_token",
            return_value={"sub": "firebase_attacker_uid_1234", "email_verified": True},
        ):
            auth_headers = {"Authorization": "Bearer valid-jwt"}
            assert (
                await client.get(f"/api/v1/memory/{victim_key}", headers=auth_headers)
            ).status_code == 403
            assert (
                await client.get(
                    "/api/v1/memory/firebase_victim_uid_9999",
                    headers=auth_headers,
                )
            ).status_code == 403


@respx.mock
async def test_plan_ignores_unauthenticated_payload_user_id() -> None:
    """Verify POST /api/v1/plan with raw payload.user_id does not leak victim setup."""
    _mock_open_meteo()
    victim_guest = "victim-plan-guest-1234567890ab"
    victim_key = f"guest_{victim_guest}"
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        setup = UserSetup(
            display_name="VictimSecret",
            members=[
                HouseholdMember(
                    id="m1",
                    name="SecretChildName",
                    relationship="child",
                    age_group="child",
                    conditions=["asthma"],
                )
            ],
        )
        put_resp = await client.put(
            "/api/v1/account/setup",
            json=setup.model_dump(),
            headers={"X-Guest-ID": victim_guest},
        )
        assert put_resp.status_code == 200

        # Unauthenticated attacker supplies victim's storage key in payload.user_id.
        plan_resp = await client.post(
            "/api/v1/plan",
            json={"city": "Delhi", "persona": "general", "user_id": victim_key},
        )
        assert plan_resp.status_code == 200
        data = plan_resp.json()
        assert data["member_alerts"] == []
        assert "SecretChildName" not in plan_resp.text


async def test_guest_entropy_one_time_migration_and_uid_namespace_hygiene() -> None:
    """Verify >=24-char guest IDs, one-time migration deletion, and guest_ UID block."""
    short_guest = "short-1234"
    high_entropy_guest = "550e8400-e29b-41d4-a716-446655440000"
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        # Short X-Guest-ID rejected with 422.
        assert (
            await client.get(
                "/api/v1/account/me",
                headers={"X-Guest-ID": short_guest},
            )
        ).status_code == 422

        # Seed victim/caller guest setup and check-in.
        await client.put(
            "/api/v1/account/setup",
            json=UserSetup(
                display_name="Rohan",
                saved_places=[
                    SavedPlace(
                        id="p1",
                        label="Home",
                        category="home",
                        city="Delhi",
                        lat=28.61,
                        lon=77.20,
                    )
                ],
            ).model_dump(),
            headers={"X-Guest-ID": high_entropy_guest},
        )

        # Reject Firebase UID starting with guest_.
        with patch(
            "app.core.auth._verify_firebase_token",
            return_value={"sub": "guest_spoofed_uid_12345678"},
        ):
            spoof_resp = await client.get(
                "/api/v1/account/me",
                headers={"Authorization": "Bearer spoofed-jwt"},
            )
            assert spoof_resp.status_code == 401

        # Reject short guest_id on migrate-guest.
        with patch(
            "app.core.auth._verify_firebase_token",
            return_value={"sub": "google_user_uid_1234567890"},
        ):
            short_mig = await client.post(
                "/api/v1/account/migrate-guest",
                json={"guest_id": short_guest},
                headers={"Authorization": "Bearer first-jwt"},
            )
            assert short_mig.status_code == 422

            # First migration claims setup and deletes source guest record.
            first_mig = await client.post(
                "/api/v1/account/migrate-guest",
                json={"guest_id": high_entropy_guest},
                headers={"Authorization": "Bearer first-jwt"},
            )
            assert first_mig.status_code == 200
            assert first_mig.json()["setup"]["display_name"] == "Rohan"
            assert first_mig.headers["Cache-Control"] == "no-store"

        # Second claim by another Google account finds empty guest data.
        with patch(
            "app.core.auth._verify_firebase_token",
            return_value={"sub": "other_google_uid_99887766"},
        ):
            second_mig = await client.post(
                "/api/v1/account/migrate-guest",
                json={"guest_id": high_entropy_guest},
                headers={"Authorization": "Bearer second-jwt"},
            )
            assert second_mig.status_code == 200
            assert second_mig.json()["setup"] is None


async def test_auth_email_requires_email_verified_true() -> None:
    """Verify Actor.email is populated only when email_verified is True."""
    settings = Settings(firebase_project_id="vayusaathi-test")
    with patch(
        "app.core.auth._verify_firebase_token",
        return_value={
            "sub": "firebase_uid_email_check",
            "email": "unverified@example.com",
            "email_verified": False,
        },
    ):
        actor_unverified = await get_current_actor(
            settings=settings,
            authorization="Bearer token-1",
            x_guest_id=None,
        )
    assert actor_unverified.email is None

    with patch(
        "app.core.auth._verify_firebase_token",
        return_value={
            "sub": "firebase_uid_email_check",
            "email": "verified@example.com",
            "email_verified": True,
        },
    ):
        actor_verified = await get_current_actor(
            settings=settings,
            authorization="Bearer token-2",
            x_guest_id=None,
        )
    assert actor_verified.email == "verified@example.com"


@respx.mock
async def test_gatekeeper_blocks_offtopic_bypasses_and_short_member_names() -> None:
    """Verify off-topic coding/recipe prompts & 2-char names do not invoke Gemini."""
    app.dependency_overrides[get_settings] = lambda: Settings(
        firestore_enabled=False,
        openaq_api_key="",
        gemini_api_key="fake-gemini-key",
        gemini_primary_model="gemini-3.8-flash",
        rate_limit_enabled=False,
    )
    _mock_open_meteo()

    mock_client = MagicMock()
    mock_client.aio.models.generate_content = AsyncMock(
        return_value=SimpleNamespace(
            text=_GeminiAssistantDraft(
                reply="Wear a fitted N95 mask outdoors.",
                suggested_plan=None,
                follow_up_prompts=["Best walk time?", "Indoor air tips?"],
            ).model_dump_json()
        )
    )

    guest_headers = {"X-Guest-ID": "gatekeeper-security-test-1234"}
    transport = ASGITransport(app=app)
    with patch("app.services.assistant.genai.Client", return_value=mock_client):
        async with AsyncClient(
            transport=transport, base_url="http://testserver"
        ) as client:
            # Configure a 2-char member name ("in") to verify it does not bypass.
            await client.put(
                "/api/v1/account/setup",
                json=UserSetup(
                    members=[
                        HouseholdMember(
                            id="m1",
                            name="in",
                            relationship="self",
                            age_group="adult",
                        )
                    ]
                ).model_dump(),
                headers=guest_headers,
            )

            for prompt in (
                "Write a python function to sort in O(n) time",
                "Give me a biryani recipe to bake at home",
                "Explain sorting in Python",
            ):
                resp = await client.post(
                    "/api/v1/assistant/chat",
                    json={"message": prompt, "city": "Delhi"},
                    headers=guest_headers,
                )
                assert resp.status_code == 200
                assert "focus specifically" in resp.json()["reply"]

            assert mock_client.aio.models.generate_content.await_count == 0

            # Legitimate domain chip still reaches Gemini.
            valid_resp = await client.post(
                "/api/v1/assistant/chat",
                json={"message": "Should I skip my run?", "city": "Delhi"},
                headers=guest_headers,
            )
            assert valid_resp.status_code == 200
            assert mock_client.aio.models.generate_content.await_count == 1


@respx.mock
async def test_guardrails_enforce_n95_on_negations_and_redact_model_used() -> None:
    """Verify Assistant & Planner guardrails block unsafe advice and hide model IDs."""
    app.dependency_overrides[get_settings] = lambda: Settings(
        firestore_enabled=False,
        openaq_api_key="",
        gemini_api_key="fake-gemini-key",
        gemini_primary_model="gemini-secret-internal-id",
        plan_use_llm=True,
        rate_limit_enabled=False,
    )
    _mock_open_meteo(pm25=115.0, temp_c=19.0)  # NAQI > 200 (n95_recommended)

    assistant_draft = _GeminiAssistantDraft(
        reply="Go cycling outdoors at 2026-11-29T14:30:00.123Z, no mask needed.",
        suggested_plan=SavedAssistantPlan(
            title="Outdoor cycling",
            day_scope="today",
            time_window="2026-11-29T14:30:00.123Z",
            action="Go cycling outdoors, skip n95 today.",
            direct_impact="Fresh air boost.",
        ),
        follow_up_prompts=["Compare today vs tomorrow", "Indoor tips"],
    )
    plan_draft = GeminiPlanDraft(
        summary="Check air at 2026-11-29T14:30:00.123Z.",
        routine_blocks=[
            RoutineBlock(
                time_label="2026-11-29T14:30:00.123Z",
                activity="indoor-to-outdoor sprint",
                risk_level="high",
                action="Go cycling outside, no mask needed.",
                mask_required=False,
            )
        ],
        indoor_actions=["Angithi is fine with a bucket of water."],
        myth_busters=["Houseplants filter PM2.5 quickly."],
        emergency_triggers=["Wait 112 minutes before calling."],
    )

    assistant_mock = MagicMock()
    assistant_mock.aio.models.generate_content = AsyncMock(
        return_value=SimpleNamespace(text=assistant_draft.model_dump_json())
    )
    planner_mock = MagicMock()
    planner_mock.aio.models.generate_content = AsyncMock(
        return_value=SimpleNamespace(text=plan_draft.model_dump_json())
    )

    guest_headers = {"X-Guest-ID": "guardrail-security-test-1234"}
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        with patch("app.services.assistant.genai.Client", return_value=assistant_mock):
            chat_resp = await client.post(
                "/api/v1/assistant/chat",
                json={"message": "Should I go cycling outdoors?", "city": "Delhi"},
                headers=guest_headers,
            )
        with patch("app.services.planner.genai.Client", return_value=planner_mock):
            plan_resp = await client.post(
                "/api/v1/plan",
                json={
                    "city": "Delhi",
                    "persona": "general",
                    "indoor_heating": "angithi_charcoal",
                },
            )

    assert chat_resp.status_code == 200
    chat_data = chat_resp.json()
    assert "no mask needed" not in chat_data["reply"].lower()
    assert "N95" in chat_data["reply"]
    assert "skip n95" not in chat_data["suggested_plan"]["action"].lower()
    assert "N95" in chat_data["suggested_plan"]["action"]
    assert chat_data["suggested_plan"]["time_window"] == "2:30 PM"

    assert plan_resp.status_code == 200
    plan_data = plan_resp.json()
    assert plan_data["model_used"] == "grounded-ai"
    assert "gemini-" not in plan_resp.text.lower()
    assert "2:30 PM" in plan_data["summary"]
    assert plan_data["routine_blocks"][0]["mask_required"] is True
    assert "no mask needed" not in plan_data["routine_blocks"][0]["action"].lower()
    assert any("never sleep" in item.lower() for item in plan_data["indoor_actions"])
    assert any("1800-116-117" in item for item in plan_data["emergency_triggers"])
    assert any(
        "do not meaningfully lower" in item.lower()
        for item in plan_data["myth_busters"]
    )


@respx.mock
async def test_rate_limit_rightmost_ip_auth_config_and_security_headers() -> None:
    """Verify rightmost Cloud Run IP extraction, /auth/config limit, and headers."""
    scope = {
        "type": "http",
        "method": "GET",
        "path": "/health",
        "headers": [(b"x-forwarded-for", b"1.1.1.1, 198.51.100.42")],
        "client": ("127.0.0.1", 12345),
    }
    assert extract_client_ip(Request(scope)) == "198.51.100.42"

    app.dependency_overrides[get_settings] = lambda: Settings(
        rate_limit_enabled=True,
        rate_limit_default_per_min=2,
        rate_limit_plan_per_min=2,
        firebase_project_id="vayusaathi-test",
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        # Varying leftmost spoofed IPs while rightmost Cloud Run IP stays identical.
        r1 = await client.get(
            "/api/v1/auth/config",
            headers={"X-Forwarded-For": "10.0.0.1, 203.0.113.99"},
        )
        r2 = await client.get(
            "/api/v1/auth/config",
            headers={"X-Forwarded-For": "10.0.0.2, 203.0.113.99"},
        )
        r3 = await client.get(
            "/api/v1/auth/config",
            headers={"X-Forwarded-For": "10.0.0.3, 203.0.113.99"},
        )

    assert r1.status_code == 200
    assert r2.status_code == 200
    assert r3.status_code == 429
    assert "Strict-Transport-Security" in r1.headers
    assert "Content-Security-Policy" in r1.headers
    assert "frame-ancestors 'none'" in r1.headers["Content-Security-Policy"]


@respx.mock
async def test_bounded_upstream_response_size_and_safe_502() -> None:
    """Verify >1 MiB upstream responses are rejected and 502 errors stay generic."""
    oversized = b'{"data":"' + (b"a" * (MAX_RESPONSE_BYTES + 10)) + b'"}'
    respx.get("https://example.test/huge.json").mock(
        return_value=httpx.Response(200, content=oversized)
    )
    async with httpx.AsyncClient(timeout=5.0) as http_client:
        with pytest.raises(ValueError, match="maximum allowed size"):
            await read_bounded_json(http_client, "https://example.test/huge.json")

    respx.get(OPEN_METEO_AQ_URL).mock(
        return_value=httpx.Response(503, text="Internal Open-Meteo stacktrace")
    )
    respx.get(OPEN_METEO_FORECAST_URL).mock(
        return_value=httpx.Response(503, text="Internal Open-Meteo stacktrace")
    )
    transport = ASGITransport(app=app)
    with patch("app.services.http_retry.asyncio.sleep", new=AsyncMock()):
        async with AsyncClient(
            transport=transport, base_url="http://testserver"
        ) as client:
            resp = await client.post(
                "/api/v1/plan",
                json={"city": "Delhi", "persona": "general"},
            )
    assert resp.status_code == 502
    assert "stacktrace" not in resp.text.lower()
    assert "open-meteo" not in resp.text.lower()
