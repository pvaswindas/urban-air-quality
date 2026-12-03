"""Pydantic schemas for the grounded conversational assistant and saved plans."""

from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.plan import LanguageType, PlanDayType


class ChatTurn(BaseModel):
    """Single user or assistant turn in conversation history.

    Attributes:
        role: Speaker role ('user' or 'assistant').
        content: Plain-English message content (max 800 chars).
    """

    role: Literal["user", "assistant"]
    content: str = Field(max_length=800)


class SavedAssistantPlan(BaseModel):
    """Actionable plan card returned by the assistant and persisted for Day Plan.

    Attributes:
        id: Server-generated UUID hex identifier when saved.
        title: Concise plan card title (max 80 chars).
        day_scope: Target day ('today' or 'tomorrow').
        time_window: Human-readable 12-hour time window.
        member_name: Optional household member name targeted by the plan.
        action: Specific actionable guidance (max 240 chars).
        trade_off: Optional realistic compromise (max 240 chars).
        direct_impact: Plain-English health impact sentence (max 240 chars).
        location_name: Optional human-readable location label.
        created_at: Internal UTC ISO-8601 timestamp (never displayed raw in UI).
    """

    id: str = ""
    title: str = Field(max_length=80)
    day_scope: Literal["today", "tomorrow"] = "today"
    time_window: str = Field(max_length=80)
    member_name: str | None = Field(default=None, max_length=50)
    action: str = Field(max_length=240)
    trade_off: str | None = Field(default=None, max_length=240)
    direct_impact: str = Field(max_length=240)
    location_name: str | None = Field(default=None, max_length=80)
    created_at: str | None = None


class AssistantChatRequest(BaseModel):
    """Request payload for POST /api/v1/assistant/chat.

    Attributes:
        message: Current user question or plan-change request (2-500 chars).
        history: Up to 6 prior conversation turns.
        city: Optional city name to resolve.
        lat: Optional latitude in decimal degrees (-90 to 90).
        lon: Optional longitude in decimal degrees (-180 to 180).
        day_type: Optional active schedule context ('weekday' or 'weekend').
        language: Preferred response language.
    """

    message: str = Field(min_length=2, max_length=500)
    history: list[ChatTurn] = Field(default_factory=list, max_length=6)
    city: str | None = None
    lat: float | None = Field(default=None, ge=-90.0, le=90.0)
    lon: float | None = Field(default=None, ge=-180.0, le=180.0)
    day_type: PlanDayType | None = None
    language: LanguageType = "en"


class AssistantChatResponse(BaseModel):
    """Response payload from POST /api/v1/assistant/chat.

    Attributes:
        reply: Concise plain-English grounded reply.
        suggested_plan: Optional saveable plan card for Day Plan.
        follow_up_prompts: 2-3 short follow-up prompt chips.
        response_source: Optional origin indicator ('llm' or 'fallback').
    """

    reply: str
    suggested_plan: SavedAssistantPlan | None = None
    follow_up_prompts: list[str] = Field(default_factory=list)
    response_source: Literal["llm", "fallback"] | None = None
