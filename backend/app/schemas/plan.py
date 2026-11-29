"""Pydantic schemas for Gemini-grounded daily routine planning."""

from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.schemas.conditions import ConditionsResponse

PersonaType = Literal[
    "general",
    "child",
    "elderly",
    "asthma_respiratory",
    "outdoor_worker",
    "runner_athlete",
]

IndoorHeatingType = Literal[
    "none",
    "electric_heater",
    "angithi_charcoal",
    "gas_geyser",
    "wood_stove",
]

LanguageType = Literal["en", "hi", "hinglish"]
RiskLevelType = Literal["low", "moderate", "high", "severe"]
PlanDayType = Literal["weekday", "weekend"]
RoutineScheduleDayType = Literal["weekday", "weekend", "daily"]


class PlanRoutineItem(BaseModel):
    """User-defined daily routine item submitted directly with PlanRequest.

    Attributes:
        id: Optional routine identifier.
        name: Routine or activity label (max 60 chars).
        preferred_time: Preferred start time in HH:MM format.
        end_time: Optional end time in HH:MM format.
        duration_min: Duration in minutes (5-480).
        intensity: Exertion intensity.
        outdoor: True when performed outdoors.
        day_type: Schedule applicability (daily, weekday, or weekend).
        member_name: Optional associated household member name.
    """

    id: str = ""
    name: str = Field(max_length=60)
    preferred_time: str = "07:30"
    end_time: str | None = None
    duration_min: int = Field(default=30, ge=5, le=480)
    intensity: Literal["low", "moderate", "high"] = "moderate"
    outdoor: bool = True
    day_type: RoutineScheduleDayType = "daily"
    member_name: str | None = Field(default=None, max_length=50)


class PlanRequest(BaseModel):
    """Request payload for generating a personalized daily safety routine.

    Attributes:
        city: Optional city name to geocode.
        lat: Optional latitude in decimal degrees (-90 to 90).
        lon: Optional longitude in decimal degrees (-180 to 180).
        location_label: Optional human-readable place/area label from client UI.
        persona: Household or individual risk profile.
        activities: Optional list of planned daily activities (max 5).
        custom_routines: Optional user-owned routine items with chosen time windows.
        indoor_heating: Primary indoor heating or water-heating appliance.
        has_air_purifier: Whether the household has an ozone-free HEPA purifier.
        language: Preferred output language for user-facing text.
        user_id: Optional user identifier for memory/setup lookup.
        day_type: Optional schedule context ('weekday' or 'weekend').
    """

    city: str | None = None
    lat: float | None = Field(default=None, ge=-90.0, le=90.0)
    lon: float | None = Field(default=None, ge=-180.0, le=180.0)
    location_label: str | None = Field(default=None, max_length=100)
    persona: PersonaType = "general"
    activities: list[str] = Field(default_factory=list, max_length=5)
    custom_routines: list[PlanRoutineItem] | None = Field(default=None, max_length=8)
    indoor_heating: IndoorHeatingType = "none"
    has_air_purifier: bool = False
    language: LanguageType = "en"
    user_id: str | None = None
    day_type: PlanDayType | None = None

    @model_validator(mode="after")
    def validate_location_input(self) -> "PlanRequest":
        """Ensure either a non-empty city or both lat and lon are provided.

        Returns:
            The validated PlanRequest instance.

        Raises:
            ValueError: If neither city nor both coordinates are supplied.
        """
        has_city = self.city is not None and bool(self.city.strip())
        has_coords = self.lat is not None and self.lon is not None
        if not has_city and not has_coords:
            raise ValueError(
                "Provide either 'city' or both 'lat' and 'lon' in the request."
            )
        return self


class RoutineBlock(BaseModel):
    """Single time-slotted daily routine recommendation.

    Attributes:
        time_label: Time window label (for example, '7:00 AM - 9:00 AM').
        activity: Activity or commute slot being guided.
        risk_level: Air and weather risk severity for this slot.
        action: Specific, actionable safety instruction.
        mask_required: Whether a fitted N95/FFP2 mask is required.
        why_it_matters: Optional plain-English cause-and-effect explanation.
        member_name: Optional household member name when tied to a member routine.
        trade_off: Optional realistic compromise when skipping is impractical.
    """

    time_label: str
    activity: str
    risk_level: RiskLevelType
    action: str
    mask_required: bool
    why_it_matters: str | None = None
    member_name: str | None = None
    trade_off: str | None = None


ProactiveCategoryType = Literal[
    "tomorrow_heads_up",
    "home_gear",
    "place_environment",
    "commute",
]


class ProactiveInsight(BaseModel):
    """Proactive, non-preachy suggestion grounded in outlook, places, and gear.

    Attributes:
        category: Insight category identifier.
        title: Concise plain-English heading.
        detail: Actionable suggestion tailored to the user's context.
        direct_impact: Concrete explanation of how acting on it helps health.
    """

    category: ProactiveCategoryType
    title: str
    detail: str
    direct_impact: str


MemberAlertStatus = Literal["safe", "caution", "mask_needed", "stay_indoors"]


class MemberAlert(BaseModel):
    """Per-member deterministic household protection alert.

    Attributes:
        member_name: Display name of the household member.
        relationship: Relationship to the primary user.
        status: Protection tier for current conditions.
        guidance: Concise one-sentence actionable guidance.
    """

    member_name: str
    relationship: str
    status: MemberAlertStatus
    guidance: str


class GeminiPlanDraft(BaseModel):
    """Structured JSON schema requested from Gemini 2.5 Flash.

    Attributes:
        summary: Concise 2-3 sentence overview tailored to conditions and persona.
        routine_blocks: Ordered daily routine recommendations.
        indoor_actions: Actionable indoor air and heating safety steps.
        myth_busters: Debunked myths relevant to current conditions.
        emergency_triggers: Red-flag symptoms and emergency helpline triggers.
    """

    summary: str
    routine_blocks: list[RoutineBlock]
    indoor_actions: list[str]
    myth_busters: list[str]
    emergency_triggers: list[str]


class PlanResponse(BaseModel):
    """Complete response payload for POST /api/v1/plan.

    Attributes:
        conditions: Live or fallback environmental conditions snapshot.
        summary: Tailored daily summary.
        routine_blocks: Time-slotted safety recommendations.
        indoor_actions: Indoor filtration, ventilation, and heating guidance.
        myth_busters: Evidence-backed myth corrections.
        emergency_triggers: Symptom red flags and Indian emergency helplines.
        model_used: Identifier of the model or fallback engine used.
        is_ai_fallback: True when deterministic fallback was used instead of Gemini.
        disclaimer: Persistent non-medical-advice notice.
    """

    conditions: ConditionsResponse
    summary: str
    routine_blocks: list[RoutineBlock]
    indoor_actions: list[str]
    myth_busters: list[str]
    emergency_triggers: list[str]
    member_alerts: list[MemberAlert] = Field(default_factory=list)
    proactive_insights: list[ProactiveInsight] = Field(default_factory=list)
    day_type: PlanDayType = "weekday"
    model_used: str
    is_ai_fallback: bool
    disclaimer: str
