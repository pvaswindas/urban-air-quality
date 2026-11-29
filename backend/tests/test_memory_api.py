"""Tests for 7-day exposure memory endpoints, summary math, and user_id validation."""

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings, get_settings
from app.main import app
from app.schemas.memory import CheckInRecord
from app.services.memory_store import (
    _build_seven_day_summary,
    clear_memory_store_cache,
)

VALID_GUEST_ID = "user_device_1234567890abcdef"
VALID_USER_ID = f"guest_{VALID_GUEST_ID}"
GUEST_HEADERS = {"X-Guest-ID": VALID_GUEST_ID}


@pytest.fixture(autouse=True)
def _reset_memory_store() -> Iterator[None]:
    """Reset the MemoryStore singleton and overrides around each test."""
    clear_memory_store_cache()
    app.dependency_overrides[get_settings] = lambda: Settings(
        firestore_enabled=False,
        openaq_api_key="",
    )
    yield
    app.dependency_overrides.clear()
    clear_memory_store_cache()


async def test_memory_profile_upsert_and_retrieval() -> None:
    """Verify PUT /memory/{user_id}/profile persists and GET returns it."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        put_resp = await client.put(
            f"/api/v1/memory/{VALID_USER_ID}/profile",
            json={
                "display_name": "Aarav",
                "home_city": "Delhi",
                "saved_cities": ["Delhi", "Shimla"],
                "persona": "asthma_respiratory",
                "activities": ["Office commute"],
                "indoor_heating": "electric_heater",
                "has_air_purifier": True,
                "language": "en",
            },
            headers=GUEST_HEADERS,
        )
        get_resp = await client.get(
            f"/api/v1/memory/{VALID_USER_ID}",
            headers=GUEST_HEADERS,
        )

    assert put_resp.status_code == 200
    assert get_resp.status_code == 200
    data = get_resp.json()
    assert data["user_id"] == VALID_USER_ID
    assert data["storage_backend"] == "in_memory"
    assert data["profile"]["display_name"] == "Aarav"
    assert data["profile"]["persona"] == "asthma_respiratory"


async def test_memory_checkin_upsert_same_day_and_summary() -> None:
    """Verify POST /memory/{user_id}/checkin upserts today and computes summary."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        first_resp = await client.post(
            f"/api/v1/memory/{VALID_USER_ID}/checkin",
            json={
                "city": "Delhi",
                "naqi": 340,
                "pm2_5": 175.0,
                "outdoor_minutes": 45,
                "wore_n95": False,
                "symptoms": ["cough"],
            },
            headers=GUEST_HEADERS,
        )
        second_resp = await client.post(
            f"/api/v1/memory/{VALID_USER_ID}/checkin",
            json={
                "city": "Delhi",
                "naqi": 360,
                "pm2_5": 195.0,
                "outdoor_minutes": 30,
                "wore_n95": True,
                "symptoms": ["cough", "eye_irritation"],
                "notes": "Wore N95 on evening commute.",
            },
            headers=GUEST_HEADERS,
        )

    assert first_resp.status_code == 200
    assert second_resp.status_code == 200
    summary = second_resp.json()["summary"]
    assert summary["days_logged"] == 1
    assert summary["avg_naqi"] == 360.0
    assert summary["severe_days"] == 1
    assert summary["mask_adherence_pct"] == 100
    assert summary["recent_symptoms"] == ["cough", "eye_irritation"]


def test_seven_day_summary_math_filters_older_than_7_days() -> None:
    """Verify 7-day summary excludes >7d records and computes averages accurately."""
    today = datetime.now(UTC).date()
    records = [
        CheckInRecord(
            city="Delhi",
            naqi=400,
            pm2_5=250.0,
            outdoor_minutes=60,
            wore_n95=False,
            symptoms=["breathlessness"],
            date_key=(today - timedelta(days=8)).isoformat(),
            logged_at="2026-11-18T10:00:00+00:00",
        ),
        CheckInRecord(
            city="Delhi",
            naqi=320,
            pm2_5=150.0,
            outdoor_minutes=40,
            wore_n95=True,
            symptoms=["cough"],
            date_key=(today - timedelta(days=2)).isoformat(),
            logged_at="2026-11-24T10:00:00+00:00",
        ),
        CheckInRecord(
            city="Delhi",
            naqi=180,
            pm2_5=84.0,
            outdoor_minutes=20,
            wore_n95=False,
            symptoms=["none"],
            date_key=today.isoformat(),
            logged_at="2026-11-26T10:00:00+00:00",
        ),
    ]
    summary = _build_seven_day_summary(records)
    assert summary.days_logged == 2
    assert summary.avg_naqi == 250.0
    assert summary.severe_days == 1
    assert summary.mask_adherence_pct == 50
    assert summary.recent_symptoms == ["cough"]


async def test_memory_rejects_invalid_user_id_with_422() -> None:
    """Verify invalid user_id (too short or path-traversal chars) returns 422."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        short_resp = await client.get("/api/v1/memory/abc", headers=GUEST_HEADERS)
        bad_chars_resp = await client.get(
            "/api/v1/memory/user$invalid!id",
            headers=GUEST_HEADERS,
        )

    assert short_resp.status_code == 422
    assert short_resp.json()["error"]["code"] == "validation_error"
    assert bad_chars_resp.status_code == 422
    assert bad_chars_resp.json()["error"]["code"] == "validation_error"
