"""Pydantic schemas for instant deterministic Quick Verdict responses."""

from typing import Literal

from pydantic import BaseModel, Field

VerdictActivityType = Literal[
    "go_for_run",
    "open_windows",
    "two_wheeler_commute",
    "kids_outdoor_play",
    "evening_walk",
]

VerdictLevelType = Literal["go", "modify", "skip"]


class VerdictRequest(BaseModel):
    """Request payload for POST /api/v1/verdict.

    Attributes:
        activity: Activity key to evaluate against live conditions and setup.
        city: Optional city name to geocode when coordinates are not provided.
        lat: Optional latitude in decimal degrees (-90 to 90).
        lon: Optional longitude in decimal degrees (-180 to 180).
    """

    activity: VerdictActivityType
    city: str | None = None
    lat: float | None = Field(default=None, ge=-90.0, le=90.0)
    lon: float | None = Field(default=None, ge=-180.0, le=180.0)


class VerdictResponse(BaseModel):
    """Instant deterministic verdict for a specific outdoor or indoor activity.

    Attributes:
        activity: Evaluated activity key.
        verdict: Action recommendation (go, modify, or skip).
        headline: Concise plain-English verdict headline.
        reason: One or two sentences grounded in live NAQI, PM2.5, and weather.
        best_window: Optional 12-hour local time window (e.g. '2:00 PM – 3:00 PM').
        gear_tip: Actionable gear or safety tip referencing user setup when present.
    """

    activity: VerdictActivityType
    verdict: VerdictLevelType
    headline: str
    reason: str
    best_window: str | None = None
    gear_tip: str
