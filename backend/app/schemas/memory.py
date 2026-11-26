"""Pydantic schemas for 7-day exposure memory, profile sync, and check-ins."""

from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.plan import IndoorHeatingType, LanguageType, PersonaType

SymptomType = Literal[
    "none",
    "cough",
    "eye_irritation",
    "throat_irritation",
    "breathlessness",
    "fatigue",
    "headache",
]


class SyncedProfile(BaseModel):
    """User profile persisted in Firestore or in-memory store.

    Attributes:
        display_name: Optional user display name (max 60 chars).
        home_city: Default home city name.
        saved_cities: Quick-select city list (max 8).
        persona: Household or individual risk profile.
        activities: Preferred daily activities (max 5).
        indoor_heating: Primary indoor heating or water-heating appliance.
        has_air_purifier: Whether the household has an ozone-free HEPA purifier.
        language: Preferred output language.
    """

    display_name: str | None = Field(default=None, max_length=60)
    home_city: str
    saved_cities: list[str] = Field(default_factory=list, max_length=8)
    persona: PersonaType = "general"
    activities: list[str] = Field(default_factory=list, max_length=5)
    indoor_heating: IndoorHeatingType = "none"
    has_air_purifier: bool = False
    language: LanguageType = "en"


class CheckInRequest(BaseModel):
    """Daily exposure and symptom check-in payload.

    Attributes:
        city: City where exposure occurred.
        naqi: Observed CPCB NAQI score (0-500).
        pm2_5: Observed PM2.5 concentration (ug/m3).
        outdoor_minutes: Total minutes spent outdoors today (0-1440).
        wore_n95: Whether a fitted N95/FFP2 mask was worn outdoors.
        symptoms: Reported symptoms for the day.
        notes: Optional short user note (max 200 chars).
    """

    city: str
    naqi: int = Field(ge=0, le=500)
    pm2_5: float = Field(ge=0.0)
    outdoor_minutes: int = Field(ge=0, le=1440)
    wore_n95: bool
    symptoms: list[SymptomType]
    notes: str | None = Field(default=None, max_length=200)


class CheckInRecord(CheckInRequest):
    """Stored daily check-in record keyed by UTC date.

    Attributes:
        date_key: UTC date string in YYYY-MM-DD format.
        logged_at: UTC ISO-8601 timestamp when logged or updated.
    """

    date_key: str
    logged_at: str


class SevenDaySummary(BaseModel):
    """Aggregated 7-day exposure and symptom summary.

    Attributes:
        days_logged: Number of distinct days logged in the last 7 days.
        avg_naqi: Mean NAQI across logged days, or None if no days logged.
        severe_days: Count of logged days with NAQI > 300.
        mask_adherence_pct: Percentage of logged days where N95 was worn.
        recent_symptoms: Deduplicated non-'none' symptoms reported recently.
        checkins: Chronologically ordered check-in records for the last 7 days.
    """

    days_logged: int
    avg_naqi: float | None = None
    severe_days: int
    mask_adherence_pct: int
    recent_symptoms: list[str]
    checkins: list[CheckInRecord]


class MemoryResponse(BaseModel):
    """Complete user memory payload returned by memory endpoints.

    Attributes:
        user_id: Anonymous device UUID or identifier.
        storage_backend: Active storage backend ('firestore' or 'in_memory').
        profile: Saved user profile, if any.
        summary: Aggregated 7-day exposure and symptom summary.
    """

    user_id: str
    storage_backend: Literal["firestore", "in_memory"]
    profile: SyncedProfile | None = None
    summary: SevenDaySummary
