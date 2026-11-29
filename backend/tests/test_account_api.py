"""Tests for Firebase Auth config, Guest Mode, UserSetup, and guest migration."""

from collections.abc import Iterator
from unittest.mock import patch

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings, get_settings
from app.main import app
from app.services.memory_store import clear_memory_store_cache


@pytest.fixture(autouse=True)
def _reset_account_state() -> Iterator[None]:
    """Reset MemoryStore singleton and overrides around each test."""
    clear_memory_store_cache()
    app.dependency_overrides[get_settings] = lambda: Settings(
        firestore_enabled=False,
        openaq_api_key="",
        gemini_api_key="",
        firebase_project_id="vayusaathi-test",
    )
    yield
    app.dependency_overrides.clear()
    clear_memory_store_cache()


def _sample_user_setup_payload(display_name: str = "Aarav") -> dict[str, object]:
    """Build a valid rich V1 UserSetup payload."""
    return {
        "display_name": display_name,
        "language": "en",
        "members": [
            {
                "id": "m1",
                "name": display_name,
                "relationship": "self",
                "age_group": "adult",
                "age": 32,
                "conditions": ["asthma"],
                "daily_role": "office_commuter",
            }
        ],
        "home_gear": {
            "indoor_devices": ["hepa_purifier", "kitchen_chimney_exhaust"],
            "personal_gear": ["n95_ffp2_mask"],
            "heating_cooking": ["lpg_png_stove", "electric_heater"],
            "custom_items": ["Corsi-Rosenthal box"],
        },
        "lifestyle": {
            "living_setup": "family",
            "work_mode": "hybrid",
            "commute_mode": "two_wheeler",
            "wake_time": "06:45",
            "sleep_time": "23:00",
            "activities": [
                {
                    "id": "act1",
                    "name": "Morning walk",
                    "preferred_time": "07:15",
                    "duration_min": 30,
                    "intensity": "moderate",
                    "outdoor": True,
                }
            ],
        },
        "saved_places": [
            {
                "id": "p1",
                "label": "Home",
                "category": "home",
                "city": "Delhi",
                "area_name": "Hauz Khas",
                "lat": 28.5494,
                "lon": 77.2001,
                "typical_start": "19:00",
                "typical_end": "08:30",
            }
        ],
    }


async def test_auth_config_enabled_and_disabled_states() -> None:
    """Verify /api/v1/auth/config reports enabled=False when incomplete."""
    app.dependency_overrides[get_settings] = lambda: Settings(
        firebase_web_api_key="",
        firebase_auth_domain="",
        firebase_project_id="",
        firebase_app_id="",
    )
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        disabled_resp = await client.get("/api/v1/auth/config")

    assert disabled_resp.status_code == 200
    assert disabled_resp.json()["enabled"] is False

    app.dependency_overrides[get_settings] = lambda: Settings(
        firebase_web_api_key="public-api-key",
        firebase_auth_domain="vayusaathi.firebaseapp.com",
        firebase_project_id="vayusaathi-prod",
        firebase_app_id="1:123:web:abc",
        contact_email="  support@example.com ",
    )
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        enabled_resp = await client.get("/api/v1/auth/config")

    assert enabled_resp.status_code == 200
    assert enabled_resp.json() == {
        "enabled": True,
        "api_key": "public-api-key",
        "auth_domain": "vayusaathi.firebaseapp.com",
        "project_id": "vayusaathi-prod",
        "app_id": "1:123:web:abc",
        "contact_email": "support@example.com",
    }


async def test_guest_mode_get_and_put_account_setup() -> None:
    """Verify Guest Mode X-Guest-ID can read and save rich UserSetup."""
    guest_id = "guest-device-1234567890abcd"
    headers = {"X-Guest-ID": guest_id}
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        put_resp = await client.put(
            "/api/v1/account/setup",
            json=_sample_user_setup_payload("Guest User"),
            headers=headers,
        )
        me_resp = await client.get("/api/v1/account/me", headers=headers)

    assert put_resp.status_code == 200
    assert me_resp.status_code == 200
    data = me_resp.json()
    assert data["user_id"] == f"guest_{guest_id}"
    assert data["is_authenticated"] is False
    assert data["setup"]["display_name"] == "Guest User"
    assert data["setup"]["members"][0]["conditions"] == ["asthma"]
    assert data["setup"]["saved_places"][0]["city"] == "Delhi"


async def test_authenticated_bearer_token_get_and_put_setup() -> None:
    """Verify valid Firebase Bearer token authenticates and persists setup."""
    headers = {"Authorization": "Bearer valid-firebase-jwt"}
    transport = ASGITransport(app=app)
    with patch(
        "app.core.auth._verify_firebase_token",
        return_value={
            "sub": "firebase_uid_998877",
            "email": "user@example.com",
            "name": "Priya",
        },
    ):
        async with AsyncClient(
            transport=transport, base_url="http://testserver"
        ) as client:
            put_resp = await client.put(
                "/api/v1/account/setup",
                json=_sample_user_setup_payload("Priya"),
                headers=headers,
            )
            me_resp = await client.get("/api/v1/account/me", headers=headers)

    assert put_resp.status_code == 200
    assert me_resp.status_code == 200
    data = me_resp.json()
    assert data["user_id"] == "firebase_uid_998877"
    assert data["is_authenticated"] is True
    assert data["setup"]["display_name"] == "Priya"


async def test_invalid_bearer_token_returns_401() -> None:
    """Verify invalid/expired Firebase Bearer token returns 401 unauthorized."""
    transport = ASGITransport(app=app)
    with patch(
        "app.core.auth._verify_firebase_token",
        side_effect=ValueError("Token expired"),
    ):
        async with AsyncClient(
            transport=transport, base_url="http://testserver"
        ) as client:
            resp = await client.get(
                "/api/v1/account/me",
                headers={"Authorization": "Bearer expired-token"},
            )

    assert resp.status_code == 401
    assert resp.json()["error"]["code"] == "unauthorized"


async def test_guest_to_google_migration_preserves_setup_and_checkins() -> None:
    """Verify POST /api/v1/account/migrate-guest copies setup and check-ins."""
    guest_id = "guest-device-9876543210abcd"
    guest_storage_key = f"guest_{guest_id}"
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        await client.put(
            "/api/v1/account/setup",
            json=_sample_user_setup_payload("Migrated User"),
            headers={"X-Guest-ID": guest_id},
        )
        await client.post(
            f"/api/v1/memory/{guest_storage_key}/checkin",
            json={
                "city": "Delhi",
                "naqi": 310,
                "pm2_5": 135.0,
                "outdoor_minutes": 25,
                "wore_n95": True,
                "symptoms": ["cough"],
            },
            headers={"X-Guest-ID": guest_id},
        )

        with patch(
            "app.core.auth._verify_firebase_token",
            return_value={"sub": "google_uid_554433", "name": "Migrated User"},
        ):
            migrate_resp = await client.post(
                "/api/v1/account/migrate-guest",
                json={"guest_id": guest_id},
                headers={"Authorization": "Bearer valid-jwt"},
            )

    assert migrate_resp.status_code == 200
    data = migrate_resp.json()
    assert data["user_id"] == "google_uid_554433"
    assert data["is_authenticated"] is True
    assert data["setup"]["display_name"] == "Migrated User"
    assert data["summary"]["days_logged"] == 1
    assert data["summary"]["avg_naqi"] == 310.0
    assert data["summary"]["recent_symptoms"] == ["cough"]
