"""Grounded conversational assistant service with Gemini and fallback."""

import asyncio
import json
import logging
import re
from typing import Literal

from google import genai
from google.genai import types
from pydantic import BaseModel, Field

from app.schemas.account import UserSetup
from app.schemas.assistant import (
    AssistantChatRequest,
    AssistantChatResponse,
    ChatTurn,
    SavedAssistantPlan,
)
from app.schemas.conditions import ConditionsResponse
from app.schemas.plan import PlanDayType
from app.services.location import haversine_km
from app.services.planner import (
    _COORDS_NAME_RE,
    PROTECTIVE_MASK_RE,
    VIGOROUS_OR_OUTDOOR_RE,
    _build_candidate_models,
    _describe_clean_hour_reason,
    _ensure_waking_window,
    _estimate_slot_metrics,
    _format_12h_time,
    _pick_waking_alternative,
    contains_unsafe_mask_advice,
    is_model_in_cooldown,
    record_gemini_failure,
    resolve_day_type,
    scrub_iso_times,
)
from app.services.rules import build_proactive_insights, extract_local_hour

logger = logging.getLogger(__name__)

ASSISTANT_TIMEOUT_SECONDS = 15.0

_CORE_DOMAIN_RE = re.compile(
    r"\b("
    r"aqi|naqi|pm2\.?5|pm10|no2|so2|o3|ozone|smog|pollut\w*|air\s+quality|"
    r"mask\w*|n95|ffp2|n99|respirator\w*|purifier\w*|hepa|asthma|copd|"
    r"inhaler\w*|breath\w*|airway\w*|lung\w*|cough\w*|wheez\w*|allerg\w*|"
    r"weather|rain\w*|humid\w*|wind\w*|carbon\s+monoxide|angithi|sigri|kangri"
    r")\b",
    re.IGNORECASE,
)

_DOMAIN_RE = re.compile(
    r"\b("
    r"aqi|naqi|pm2\.?5|pm10|no2|so2|o3|ozone|carbon\s+monoxide|air\s+quality|"
    r"indoor\s+air|outdoor\s+air|clean\s+air|bad\s+air|smog|smoke|dust|haze|pollut\w*|"
    r"breath\w*|airway\w*|lung\w*|who|weather|wind\w*|temp\w*|humid\w*|rain\w*|fog\w*|"
    r"mist\w*|cold\s+wave|chill\w*|forecast\w*|uv\s+index|storm\w*|"
    r"mask\w*|n95|ffp2|n99|respirator\w*|purifier\w*|hepa|air\s+filter\w*|"
    r"split\s+ac|air\s+condition\w*|cooler\w*|vent\w*|window\w*|exhaust\w*|chimney\w*|"
    r"heater\w*|geyser\w*|angithi|sigri|kangri|stove\w*|incense|coil\w*|inhaler\w*|corsi|"
    r"indoor\w*|inside|outdoor\w*|outside|walk\w*|stroll\w*|shop\w*|grocer\w*|errand\w*|market\w*|mall\w*|cafe\w*|"
    r"(?:go\s+for\s+a\s+|morning\s+|evening\s+|outdoor\s+|skip\s+(?:my\s+|the\s+)?)run(?:ning)?|"
    r"jog\w*|sprint\w*|exercis\w*|workout\w*|yoga|"
    r"outdoor\s+play|play\s+outside|play\s+outdoors?|park\w*|gym\w*|school\w*|college\w*|"
    r"office\w*|commut\w*|two[- ]?wheeler\w*|auto[- ]?rickshaw|school\s+bus|ac\s+bus|"
    r"metro|cycl\w*|bike\w*|scooter\w*|ride|riding|drive|driving|town|heading\s+out|right\s+now|"
    r"traffic|routine\w*|schedul\w*|timing\w*|safe\w*|today|tomorrow|"
    r"morning\w*|afternoon\w*|evening\w*|night\w*|tonight|midday|weekend\w*|weekday\w*|"
    r"compar\w*|shift\w*|adjust\w*|health\w*|symptom\w*|cough\w*|wheez\w*|throat\w*|"
    r"eye\w*|headache\w*|fatigu\w*|asthma\w*|copd|allerg\w*|sinus\w*|heart|pregnan\w*|"
    r"migraine\w*|doctor\w*|emergenc\w*|hospital\w*|pet\w*|dog\w*|cat\w*|bird\w*|"
    r"family|household|kid\w*|child\w*|baby|babies|infant\w*|toddler\w*|parent\w*|"
    r"mom|mother|dad|father|grandparent\w*|grandma|grandpa|brother\w*|sister\w*|"
    r"partner\w*|spouse|husband|wife|relative\w*|roommate\w*|caregiver\w*|"
    r"senior\w*|elder\w*|member\w*|at\s+home|bedroom\w*|kitchen\w*|"
    r"neighborhood\w*|neighbourhood\w*|go\s+out|step\s+out"
    r")\b",
    re.IGNORECASE,
)

_GREETING_RE = re.compile(
    r"^(?:"
    r"(?:hi+|hello+|hey+|heyy+|namaste|howdy|yo|gm|good\s+(?:morning|afternoon|evening|night))"
    r"(?:\s+(?:there|vayusaathi|team|friend|everyone|all))?"
    r"(?:\s+(?:how\s+(?:are|r)\s+(?:you|u)|what\s*'?s\s+up|whats\s+up|sup))?"
    r"|how\s+(?:are|r)\s+(?:you|u)(?:\s+doing)?"
    r"|what\s*'?s\s+up|whats\s+up|sup"
    r"|(?:ok|okay|cool|great|nice|awesome)?\s*(?:thanks|thank\s+you|thx|ty)(?:\s+so\s+much)?"
    r"|ok|okay|cool|great|nice|awesome|bye|goodbye|see\s+you|ping|test"
    r")$"
)

_OFF_TOPIC_RE = re.compile(
    r"\b("
    r"python|javascript|typescript|java|c\+\+|sql|html|css|code|coding|program\w*|"
    r"function|algorithm\w*|sort\w*|regex|debug\w*|movie\w*|film\w*|netflix|song\w*|"
    r"music|anime|cricket|football|game\w*|recipe\w*|pasta|biryani|pizza|cake|bake\w*|"
    r"math\w*|algebra|calculus|equation\w*|solve|capital\s+of|president|bitcoin|"
    r"crypto|stock\w*|joke\w*|poem\w*|essay\w*|story|recommend\w*"
    r")\b",
    re.IGNORECASE,
)

_SYSTEM_INSTRUCTION = (
    "You are VayuSaathi, a calm, helpful urban air quality and winter health "
    "companion in India. Answer the user's question concisely in plain language "
    "strictly grounded in the provided JSON environmental data and household setup.\n"
    "RULES:\n"
    "1. Never advise unmasked vigorous outdoor exercise when NAQI > 200 (Poor or "
    "worse) or when `mask_tier` is `n95_recommended` or `n95_mandatory`.\n"
    "2. Never leak raw ISO timestamps (use 12-hour AM/PM times like 4:00 PM), "
    "AI model names, or internal storage names.\n"
    "3. Explain practical trade-offs and direct health impact clearly, factoring "
    "in `pets`, joint-family (`kids_and_parents`) or `infant_toddler` needs, "
    "`sensitive_eyes`, `auto_rickshaw` exposure, evaporative coolers, standard "
    "split ACs, and incense/mosquito coils when present in `user_setup`.\n"
    "4. ONLY return a `suggested_plan` when the user asks about scheduling, "
    "timing an outing, adjusting a routine, or comparing today vs. tomorrow; "
    "leave `suggested_plan` as null for general pollution, immediate trip, or "
    "indoor air questions.\n"
    "5. Provide 2-3 short `follow_up_prompts` chips.\n"
    "6. Respond in the requested `language` ('en', 'hi', or 'hinglish').\n"
    "7. NEVER suggest outdoor walks, shopping, commutes, errands, or window "
    "ventilation between 10:00 PM and 4:59 AM (no 12 AM - 4 AM slots). Keep outdoor "
    "windows in 5:00 AM - 9:00 PM and window ventilation in 6:00 AM - 8:00 PM, "
    "and never use the phrases 'waking window' or 'waking hours'.\n"
    "8. For Moderate/Poor air, explain why the chosen time carries risk, give concrete "
    "'If you still go' steps (N95/FFP2, quieter lanes, shorter duration), and offer an "
    "optional cleaner daytime alternative with why + health impact. For Very Poor/"
    "Severe air, clearly advise avoiding or postponing if possible and still give an "
    "'If you must step out' protection plan. Never display raw lat/lon coordinates."
)

AssistantIntent = Literal[
    "pollution_sources",
    "immediate_trip",
    "indoor_air",
    "schedule_or_window",
]


class _GeminiAssistantDraft(BaseModel):
    """Structured JSON schema requested from Gemini."""

    reply: str
    suggested_plan: SavedAssistantPlan | None = None
    follow_up_prompts: list[str] = Field(default_factory=list, max_length=3)


def _default_follow_ups(setup: UserSetup | None) -> list[str]:
    """Return 2-3 adaptive follow-up chips for solo vs. household users."""
    has_family = setup is not None and (
        setup.lifestyle.living_setup != "alone" or len(setup.members) > 1
    )
    if has_family:
        return [
            "Best walk time for parents?",
            "Compare today vs tomorrow",
            "Indoor air tips for tonight",
        ]
    return [
        "Best time for a walk today?",
        "Compare today vs tomorrow",
        "Indoor air tips for tonight",
    ]


def _apply_assistant_guardrails(
    draft: _GeminiAssistantDraft,
    conditions: ConditionsResponse,
    setup: UserSetup | None,
    *,
    intent: AssistantIntent = "schedule_or_window",
) -> AssistantChatResponse:
    """Enforce safety invariants, 12-hour times, and clean follow-up chips."""
    reply = scrub_iso_times(draft.reply.strip())
    is_high_risk = conditions.naqi.index > 200 or conditions.safety.mask_tier in {
        "n95_recommended",
        "n95_mandatory",
    }
    if is_high_risk:
        if contains_unsafe_mask_advice(reply):
            reply = (
                "Current air quality is unsafe for unmasked outdoor activity. "
                "Wear a fitted N95/FFP2 mask outdoors or shift activity indoors."
            )
        elif not PROTECTIVE_MASK_RE.search(reply):
            reply = (
                f"{reply} Wear a fitted N95/FFP2 mask outdoors or shift "
                "activity indoors."
            )

    if conditions.safety.co_heating_warning:
        lower_reply = reply.lower()
        if not any(
            kw in lower_reply
            for kw in ("carbon monoxide", "co safety", "angithi", "ventilation")
        ):
            reply = (
                f"{reply} CO safety: Never sleep in a closed room with a lit "
                "angithi, wood stove, or unvented gas geyser."
            )

    plan = draft.suggested_plan if intent == "schedule_or_window" else None
    if plan is not None:
        cleaned_action = scrub_iso_times(plan.action.strip())[:240]
        if is_high_risk:
            if contains_unsafe_mask_advice(cleaned_action):
                cleaned_action = (
                    "Move activity indoors with filtered air, or wear a fitted "
                    "N95/FFP2 mask if stepping out."
                )
            elif (
                VIGOROUS_OR_OUTDOOR_RE.search(cleaned_action)
                and not PROTECTIVE_MASK_RE.search(cleaned_action)
            ) or not PROTECTIVE_MASK_RE.search(cleaned_action):
                suffix = " Wear a fitted N95/FFP2 mask or shift indoors."
                cleaned_action = f"{cleaned_action[: 240 - len(suffix)]}{suffix}"

        plan = plan.model_copy(
            update={
                "id": "",
                "title": scrub_iso_times(plan.title.strip())[:80],
                "time_window": scrub_iso_times(plan.time_window.strip())[:80],
                "action": cleaned_action,
                "trade_off": (
                    scrub_iso_times(plan.trade_off.strip())[:240]
                    if plan.trade_off
                    else None
                ),
                "direct_impact": scrub_iso_times(plan.direct_impact.strip())[:240],
                "location_name": plan.location_name or conditions.location.name,
                "created_at": None,
            }
        )

    prompts = [
        scrub_iso_times(p.strip())[:80] for p in draft.follow_up_prompts if p.strip()
    ][:3]
    if len(prompts) < 2:
        prompts = _default_follow_ups(setup)

    return AssistantChatResponse(
        reply=reply,
        suggested_plan=plan,
        follow_up_prompts=prompts,
        response_source="llm",
    )


def _match_member_name(message: str, setup: UserSetup | None) -> str | None:
    """Match a configured household member name mentioned in the message."""
    if setup is None or not setup.members:
        return None
    lower_msg = message.lower()
    for member in setup.members:
        if member.name.strip() and member.name.strip().lower() in lower_msg:
            return member.name.strip()
    if any(
        kw in lower_msg
        for kw in ("kid", "child", "children", "school", "infant", "toddler", "baby")
    ):
        for member in setup.members:
            if (
                member.age_group in {"child", "teen", "infant"}
                or member.daily_role == "infant_toddler"
            ):
                return member.name.strip()
    if any(kw in lower_msg for kw in ("father", "dad")):
        for member in setup.members:
            if member.relationship in {"father", "parent"}:
                return member.name.strip()
    if any(kw in lower_msg for kw in ("mother", "mom")):
        for member in setup.members:
            if member.relationship in {"mother", "parent"}:
                return member.name.strip()
    if any(
        kw in lower_msg
        for kw in (
            "parent",
            "senior",
            "elder",
            "grandparent",
            "grandma",
            "grandpa",
        )
    ):
        for member in setup.members:
            if member.age_group == "senior" or member.relationship in {
                "parent",
                "father",
                "mother",
                "elderly",
                "grandparent",
            }:
                return member.name.strip()
    for rel_kw in ("brother", "sister", "partner", "friend", "colleague", "caregiver"):
        if rel_kw in lower_msg:
            for member in setup.members:
                if member.relationship == rel_kw:
                    return member.name.strip()
    return None


def _has_domain_signal(text: str, setup: UserSetup | None) -> bool:
    """Return True when text mentions air/weather/health/routine or saved names."""
    if _DOMAIN_RE.search(text):
        return True
    if setup is not None:
        lower_text = text.lower()
        for member in setup.members:
            name = member.name.strip().lower()
            if len(name) >= 3 and re.search(rf"\b{re.escape(name)}\b", lower_text):
                return True
        for place in setup.saved_places:
            for token in (place.label.strip().lower(), place.city.strip().lower()):
                if len(token) >= 3 and re.search(
                    rf"\b{re.escape(token)}\b", lower_text
                ):
                    return True
    return False


def _run_zero_token_gatekeeper(
    *,
    request: AssistantChatRequest,
    conditions: ConditionsResponse,
    setup: UserSetup | None,
) -> AssistantChatResponse | None:
    """Return an instant zero-token response for greetings or off-topic prompts."""
    raw = request.message.strip()
    normalized = re.sub(r"[^\w\s']", " ", raw.lower())
    normalized = re.sub(r"\s+", " ", normalized).strip()
    city_name = conditions.location.name.strip()
    city_label = (
        city_name
        if city_name and city_name.lower() != "current location"
        else "your area"
    )
    follow_ups = _default_follow_ups(setup)

    if _GREETING_RE.fullmatch(normalized):
        return AssistantChatResponse(
            reply=(
                f"I'm here and tracking live air in {city_label}. Ask me about "
                "outdoor timing, today vs. tomorrow, or protection for your "
                "household."
            ),
            suggested_plan=None,
            follow_up_prompts=follow_ups,
        )

    off_topic_reply = AssistantChatResponse(
        reply=(
            "I'm VayuSaathi — I focus specifically on live air quality, weather, "
            f"and daily household health planning for {city_label}. Ask me about "
            "safe outdoor windows, masks, indoor air, or today vs. tomorrow."
        ),
        suggested_plan=None,
        follow_up_prompts=follow_ups,
    )

    if _OFF_TOPIC_RE.search(raw) and not _CORE_DOMAIN_RE.search(raw):
        return off_topic_reply

    if _has_domain_signal(raw, setup):
        return None

    tokens = normalized.split()
    has_domain_history = any(
        _has_domain_signal(turn.content, setup) for turn in request.history[-6:]
    )
    if has_domain_history and len(tokens) <= 7:
        return None

    return off_topic_reply


_QUERY_TIME_RE = re.compile(
    r"\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b|\b([01]?\d|2[0-3]):([0-5]\d)\b",
    re.IGNORECASE,
)


def _extract_queried_hhmm(message: str) -> str | None:
    """Extract an optional user-mentioned clock time into HH:MM format."""
    match = _QUERY_TIME_RE.search(message)
    if match is None:
        return None
    if match.group(3) is not None:
        hr12 = int(match.group(1))
        mins = match.group(2) or "00"
        ampm = match.group(3).lower()
        if not 1 <= hr12 <= 12:
            return None
        hr24 = 0 if hr12 == 12 else hr12
        if ampm == "pm":
            hr24 += 12
        return f"{hr24:02d}:{mins}"
    hr24 = int(match.group(4))
    mins = match.group(5)
    return f"{hr24:02d}:{mins}"


def _clean_assistant_location_name(
    conditions: ConditionsResponse,
    setup: UserSetup | None,
) -> str:
    """Resolve a human-readable place name without leaking raw coordinates."""
    raw = conditions.location.name.strip()
    if raw and not _COORDS_NAME_RE.match(raw) and raw.lower() != "current location":
        return raw
    if setup is not None and setup.saved_places:
        for place in setup.saved_places:
            if (
                haversine_km(
                    conditions.location.lat,
                    conditions.location.lon,
                    place.lat,
                    place.lon,
                )
                <= 5.0
            ):
                return place.city.strip() or place.label.strip()
    return "your area"


_POLLUTION_SOURCE_RE = re.compile(
    r"\b("
    r"dust|road\s*work\w*|construction|vehicl\w*|smoke|burn\w*|stubble|"
    r"what\s+kind|type\s+of\s+pollut\w*|causing|source\w*|contributor\w*|"
    r"why\s+is\s+(?:the\s+)?air|pm10|no2|industrial"
    r")\b",
    re.IGNORECASE,
)
_IMMEDIATE_TRIP_RE = re.compile(
    r"\b("
    r"right\s+now|going\s+out\s+now|heading\s+out|to\s+town|bike\s+ride|"
    r"two[- ]?wheeler|scooter|riding\s+now|errands?\s+now|step\s+out\s+now|"
    r"leaving\s+now|currently|at\s+the\s+moment|going\s+to\s+town"
    r")\b",
    re.IGNORECASE,
)
_INDOOR_AIR_RE = re.compile(
    r"\b("
    r"window\w*|purifier\w*|hepa|indoor\w*|inside|sleep\w*|ventilat\w*|"
    r"air\s+out|room\w*|kitchen|exhaust|split\s+ac|cooler\w*|incense|coil\w*"
    r")\b",
    re.IGNORECASE,
)
_SCHEDULE_INTENT_RE = re.compile(
    r"\b("
    r"best\s+time|when\s+(?:to|should|can)|tomorrow|compare|adjust|schedul\w*|"
    r"plan\b|shift|walk\w*|run(?:ning)?|jog\w*|cycl\w*|outdoor\s+play|routine"
    r")\b",
    re.IGNORECASE,
)


def classify_assistant_intent(
    message: str,
    history: list[ChatTurn] | None = None,
) -> AssistantIntent:
    """Classify a domain question into one of four conversational intents."""
    lower_msg = message.lower()
    negated_schedule = bool(
        re.search(r"\b(?:didn'?t|did\s+not|not)\s+ask\s+(?:for|about)\b", lower_msg)
    )
    if _POLLUTION_SOURCE_RE.search(lower_msg):
        return "pollution_sources"
    if _IMMEDIATE_TRIP_RE.search(lower_msg) and "tomorrow" not in lower_msg:
        return "immediate_trip"
    if (
        _INDOOR_AIR_RE.search(lower_msg)
        and not _QUERY_TIME_RE.search(lower_msg)
        and "tomorrow" not in lower_msg
        and not re.search(
            r"\b(?:walk\w*|jog\w*|cycl\w*|outdoor\s+play|play\s+outside|"
            r"(?:go\s+(?:for\s+a\s+)?|morning\s+|evening\s+|outdoor\s+)run(?:ning)?)\b",
            lower_msg,
        )
    ):
        return "indoor_air"
    if negated_schedule and history:
        return "immediate_trip"
    if _SCHEDULE_INTENT_RE.search(lower_msg) or _QUERY_TIME_RE.search(lower_msg):
        return "schedule_or_window"
    return "schedule_or_window"


def _build_pollution_source_reply(
    *,
    place_label: str,
    conditions: ConditionsResponse,
) -> str:
    """Explain likely local pollution contributors from live pollutant ratios."""
    naqi = conditions.naqi
    pm25 = conditions.pollutants.pm2_5
    pm10 = conditions.pollutants.pm10
    no2 = conditions.pollutants.no2
    co: float | None = getattr(conditions.pollutants, "co", None)
    wind = conditions.weather.wind_kph

    clues: list[str] = []
    if pm10 is not None and pm25 is not None and pm25 > 0:
        ratio = pm10 / pm25
        if ratio >= 1.8:
            clues.append(
                f"Coarse PM10 ({round(pm10)} µg/m³) is elevated relative to PM2.5 "
                f"({round(pm25)} µg/m³), which commonly points to road dust, "
                "construction, or dry soil resuspension."
            )
        else:
            clues.append(
                f"Fine PM2.5 ({round(pm25)} µg/m³) makes up a large share alongside "
                f"PM10 ({round(pm10)} µg/m³), typical of vehicle exhaust, regional "
                "smoke, and stagnant urban haze."
            )
    elif pm25 is not None:
        clues.append(
            f"Fine PM2.5 is {round(pm25)} µg/m³, which typically reflects traffic "
            "exhaust, combustion smoke, or regional haze."
        )

    if no2 is not None and no2 >= 40:
        clues.append(
            f"NO2 is elevated ({round(no2)} µg/m³), suggesting active motor-vehicle "
            "traffic nearby."
        )
    if co is not None and co >= 2.0:
        clues.append(
            f"CO is noticeable ({round(co, 1)} mg/m³), consistent with dense traffic "
            "or nearby burning."
        )

    wind_note = (
        f"Calm wind ({wind} km/h) is letting particles linger near street level."
        if wind < 6
        else f"Current wind ({wind} km/h) is helping disperse surface build-up."
    )
    return (
        f"{place_label} is at NAQI {naqi.index} ({naqi.category}). "
        + " ".join(clues)
        + f" {wind_note} Note: ambient sensors measure particle and gas levels "
        "rather than pinpointing exact individual sources."
    )


def _build_immediate_trip_reply(
    *,
    place_label: str,
    conditions: ConditionsResponse,
    mask_needed: bool,
) -> str:
    """Summarize right-now conditions, mask/visor advice, and 2-hour trend."""
    naqi = conditions.naqi
    weather = conditions.weather
    points = conditions.hourly_window.hourly_pm25_24h
    trend_note = "Air levels look fairly steady over the next couple of hours."
    if len(points) >= 3:
        now_pm = points[0].pm2_5
        next_pm = points[2].pm2_5
        if next_pm > now_pm + 10:
            trend_note = (
                "Particles are projected to climb slightly over the next 2 hours."
            )
        elif next_pm < now_pm - 10:
            trend_note = "Air is projected to ease slightly over the next 2 hours."

    protection = (
        "Wear a fitted N95/FFP2 mask and keep your helmet visor or protective "
        "glasses down in traffic."
        if mask_needed or naqi.index > 100
        else "Standard road gear is fine; keep a light mask handy on dusty stretches."
    )
    return (
        f"Right now in {place_label}, air is NAQI {naqi.index} ({naqi.category}) "
        f"at {weather.temp_c}°C and {weather.humidity_pct}% humidity. "
        f"{protection} {trend_note}"
    )


def _build_indoor_air_reply(
    *,
    place_label: str,
    conditions: ConditionsResponse,
    setup: UserSetup | None,
    best_window_label: str,
) -> str:
    """Return live window ventilation and purifier guidance."""
    naqi = conditions.naqi
    has_purifier = setup is not None and (
        "hepa_purifier" in setup.home_gear.indoor_devices
    )
    vent_slot = conditions.hourly_window.ventilation_window_slot
    vent_label = (
        f"{_format_12h_time(vent_slot.start_time)} – "
        f"{_format_12h_time(vent_slot.end_time)}"
        if vent_slot is not None
        else best_window_label
    )

    if naqi.index > 200:
        base = (
            f"Keep windows closed in {place_label} right now (NAQI {naqi.index}, "
            f"{naqi.category}). "
        )
        purifier_tip = (
            "Run your HEPA purifier on medium/high with bedroom doors shut."
            if has_purifier
            else (
                "Use kitchen exhaust while cooking and wet-mop floors "
                "instead of dry sweeping."
            )
        )
    elif naqi.index > 100:
        base = (
            f"Keep main road-facing windows closed in {place_label} "
            f"(NAQI {naqi.index}); if you need fresh air, open briefly for "
            f"15–20 minutes around {vent_label}. "
        )
        purifier_tip = (
            "Keep your HEPA purifier on auto or medium overnight."
            if has_purifier
            else (
                "Run kitchen exhaust while cooking and avoid incense or "
                "mosquito coils indoors."
            )
        )
    else:
        base = (
            f"Outdoor air in {place_label} is {naqi.category} (NAQI {naqi.index}) — "
            f"you can cross-ventilate rooms for 20 minutes around {vent_label}. "
        )
        purifier_tip = (
            "You can keep your HEPA purifier on low or auto."
            if has_purifier
            else "Keep rooms dust-free with damp wiping."
        )

    co_note = (
        " CO safety: never sleep in a closed room with a lit angithi, charcoal stove, "
        "or unvented gas geyser."
        if conditions.safety.co_heating_warning
        else ""
    )
    return f"{base}{purifier_tip}{co_note}"


def _build_deterministic_assistant_reply(
    *,
    request: AssistantChatRequest,
    conditions: ConditionsResponse,
    setup: UserSetup | None,
    day_type: PlanDayType,
    intent: AssistantIntent = "schedule_or_window",
) -> AssistantChatResponse:
    """Generate a deterministic, grounded reply when Gemini is unavailable."""
    lower_msg = request.message.lower()
    naqi = conditions.naqi
    place_label = _clean_assistant_location_name(conditions, setup)
    best_win = _ensure_waking_window(
        conditions.hourly_window.best_outdoor_window, 5, 21
    )
    best_window_label = (
        f"{_format_12h_time(best_win.start_time)} – "
        f"{_format_12h_time(best_win.end_time)}"
        if best_win is not None
        else "2:00 PM – 4:00 PM"
    )
    mask_needed = conditions.safety.mask_tier in {
        "n95_recommended",
        "n95_mandatory",
    }
    matched_member = _match_member_name(request.message, setup)
    outlook = conditions.tomorrow_outlook

    if intent == "pollution_sources":
        return AssistantChatResponse(
            reply=_build_pollution_source_reply(
                place_label=place_label, conditions=conditions
            ),
            suggested_plan=None,
            follow_up_prompts=_default_follow_ups(setup),
            response_source="fallback",
        )

    if intent == "immediate_trip":
        return AssistantChatResponse(
            reply=_build_immediate_trip_reply(
                place_label=place_label,
                conditions=conditions,
                mask_needed=mask_needed,
            ),
            suggested_plan=None,
            follow_up_prompts=_default_follow_ups(setup),
            response_source="fallback",
        )

    if intent == "indoor_air":
        return AssistantChatResponse(
            reply=_build_indoor_air_reply(
                place_label=place_label,
                conditions=conditions,
                setup=setup,
                best_window_label=best_window_label,
            ),
            suggested_plan=None,
            follow_up_prompts=_default_follow_ups(setup),
            response_source="fallback",
        )

    if ("tomorrow" in lower_msg or "compare" in lower_msg) and outlook is not None:
        reply = (
            f"Right now {place_label} is at NAQI {naqi.index} "
            f"({naqi.category}). {outlook.summary}"
        )
        suggested = SavedAssistantPlan(
            title="Tomorrow's cleaner window",
            day_scope="tomorrow",
            time_window=outlook.best_window,
            member_name=matched_member,
            action=(
                f"Plan essential outdoor time around {outlook.best_window}. "
                + (
                    "If stepping out near peak hours, keep the trip short "
                    "with a fitted N95/FFP2."
                    if outlook.peak_naqi > 150
                    else "Enjoy comfortable pacing during cleaner daytime hours."
                )
            )[:240],
            trade_off=(
                f"Peak haze is expected near {outlook.peak_time} "
                f"(NAQI ~{outlook.peak_naqi}); if you still go then, wear a "
                "fitted N95 and stick to calmer lanes."
                if outlook.peak_naqi > 150
                else "Keep vigorous workouts toward the cleaner daytime window."
            ),
            direct_impact=(
                "Timing errands for tomorrow's cleaner window cuts fine-dust intake."
            ),
            location_name=place_label,
        )
        return AssistantChatResponse(
            reply=reply,
            suggested_plan=suggested,
            follow_up_prompts=_default_follow_ups(setup),
            response_source="fallback",
        )

    queried_hhmm = _extract_queried_hhmm(request.message)
    queried_hour = extract_local_hour(queried_hhmm) if queried_hhmm else None
    is_night_query = queried_hour is not None and (
        queried_hour < 5 or queried_hour >= 22
    )
    if queried_hhmm and not is_night_query:
        slot_naqi, slot_cat, slot_pm25 = _estimate_slot_metrics(
            conditions=conditions,
            preferred_time=queried_hhmm,
            end_time=None,
        )
        alt_win = _pick_waking_alternative(
            conditions=conditions,
            chosen_start_hour=queried_hour,
            slot_pm25=slot_pm25,
        )
        alt_label = (
            f"{_format_12h_time(alt_win.start_time)} – "
            f"{_format_12h_time(alt_win.end_time)}"
            if alt_win is not None
            else best_window_label
        )
        alt_why = (
            _describe_clean_hour_reason(extract_local_hour(alt_win.start_time))
            if alt_win is not None
            else _describe_clean_hour_reason(
                extract_local_hour(best_win.start_time) if best_win else 14
            )
        )
        queried_12h = _format_12h_time(queried_hhmm)
        if slot_naqi > 300:
            action = (
                f"Avoid or postpone going out at {queried_12h} if possible "
                f"({slot_cat}, NAQI ~{slot_naqi}). If you must step out: wear a "
                "fitted N95/FFP2 mask, minimize time outdoors, avoid exertion, "
                "and recover indoors afterward."
            )
            trade_off = f"Optional cleaner window: {alt_label}. Why it helps: {alt_why}"
        elif slot_naqi > 100:
            action = (
                f"Around {queried_12h} in {place_label}, air is {slot_cat.lower()} "
                f"(NAQI ~{slot_naqi}), increasing roadside dust exposure. "
                "If you still go: wear a fitted N95/FFP2 mask, pick calmer streets, "
                "and keep your trip short (~20–25 min)."
            )
            trade_off = (
                f"Optional cleaner window: {alt_label}. Why it helps: {alt_why}"
                if alt_win is not None
                else "Combine stops into one brief trip with a fitted N95/FFP2 mask."
            )
        else:
            action = (
                f"{queried_12h} looks like a good time in {place_label} ({slot_cat}, "
                f"NAQI ~{slot_naqi}). Enjoy comfortable pacing, carry water, and pick "
                "calmer lanes away from heavy traffic."
            )
            trade_off = "Monitor personal comfort if sensitive to mild road dust."

        reply = f"{action} {trade_off}" if slot_naqi > 100 else action
        suggested = SavedAssistantPlan(
            title=f"Plan around {queried_12h}",
            day_scope="today",
            time_window=alt_label
            if (alt_win is not None and slot_naqi > 100)
            else queried_12h,
            member_name=matched_member,
            action=action[:240],
            trade_off=trade_off[:240],
            direct_impact=(
                "Lowering fine-dust intake eases throat irritation and protects lungs."
            ),
            location_name=place_label,
        )
        return AssistantChatResponse(
            reply=reply,
            suggested_plan=suggested,
            follow_up_prompts=_default_follow_ups(setup),
            response_source="fallback",
        )

    is_activity_query = any(
        kw in lower_msg
        for kw in (
            "walk",
            "run",
            "play",
            "outside",
            "outdoor",
            "evening",
            "morning",
            "adjust",
            "plan",
            "commute",
            "shop",
            "errand",
            "grocer",
        )
    )
    person_label = matched_member or "you"
    if naqi.index > 300:
        action = (
            f"Avoid or postpone outdoor plans for {person_label} today if possible "
            f"(NAQI {naqi.index}, {naqi.category}). If you must step out: wear a "
            "fitted N95/FFP2 mask, keep time outside brief, and recover indoors."
        )
        trade_off = (
            f"If flexible, use {best_window_label} for brief errands with an N95, "
            "or shift activity indoors."
        )
    elif mask_needed:
        action = (
            f"Air in {place_label} is {naqi.category} (NAQI {naqi.index}), increasing "
            f"airway strain. If you still go out for {person_label}'s routine: wear a "
            "fitted N95/FFP2 mask, stick to calmer lanes, and keep outdoor time brief."
        )
        trade_off = (
            f"Optional cleaner window: {best_window_label} "
            "(when daytime breeze lowers haze)."
        )
    elif naqi.index > 100:
        action = (
            f"Air is moderately polluted (NAQI {naqi.index}). If you still go out on "
            f"this {day_type} schedule: keep exertion gentle, avoid main traffic, and "
            "consider an N95 if sensitive."
        )
        trade_off = (
            f"Optional cleaner window: {best_window_label} for longer walks or errands."
        )
    else:
        action = (
            f"Conditions are {naqi.category} (NAQI {naqi.index}); enjoy outdoor "
            f"time around {best_window_label} with comfortable pacing and water."
        )
        trade_off = (
            "Pick tree-lined or low-traffic lanes if sensitive to mild road dust."
        )

    if is_activity_query or matched_member is not None:
        reply = (
            f"{place_label} is currently at NAQI {naqi.index} "
            f"({naqi.category}), with the cleanest daytime window around "
            f"{best_window_label}. {action}"
        )
    else:
        reply = (
            f"{place_label} is at NAQI {naqi.index} ({naqi.category}) "
            f"and {conditions.weather.temp_c}°C. The cleanest time today is "
            f"{best_window_label}. {action}"
        )

    suggested = SavedAssistantPlan(
        title=(
            f"Adjusted plan for {matched_member}"
            if matched_member is not None
            else "Adjusted outdoor plan"
        ),
        day_scope="today",
        time_window=best_window_label,
        member_name=matched_member,
        action=action[:240],
        trade_off=trade_off[:240],
        direct_impact=(
            "Matching outdoor timing and protection to live dust levels reduces "
            "airway irritation."
        ),
        location_name=place_label,
    )
    return AssistantChatResponse(
        reply=reply,
        suggested_plan=suggested,
        follow_up_prompts=_default_follow_ups(setup),
        response_source="fallback",
    )


def _build_assistant_prompt(
    *,
    request: AssistantChatRequest,
    conditions: ConditionsResponse,
    setup: UserSetup | None,
    day_type: PlanDayType,
    intent: AssistantIntent,
) -> str:
    """Build grounded prompt JSON for Gemini without logging PII."""
    insights = build_proactive_insights(conditions, setup, day_type)
    setup_payload: dict[str, object] | None = None
    if setup is not None:
        setup_payload = {
            "members": [
                {
                    "name": m.name,
                    "relationship": m.relationship,
                    "age_group": m.age_group,
                    "conditions": m.conditions,
                    "daily_role": m.daily_role,
                    "commute_mode": m.commute_mode,
                    "open_to_public_transit": m.open_to_public_transit,
                    "routines": [
                        r.model_dump()
                        for r in m.routines
                        if r.day_type in {"daily", day_type}
                    ],
                }
                for m in setup.members
            ],
            "home_gear": setup.home_gear.model_dump(),
            "lifestyle": setup.lifestyle.model_dump(),
            "saved_places": [
                {"label": p.label, "category": p.category, "city": p.city}
                for p in setup.saved_places
            ],
        }

    context = {
        "language": request.language,
        "active_day_type": day_type,
        "detected_intent": intent,
        "history": [
            turn.model_copy(update={"content": turn.content[:400]}).model_dump()
            for turn in request.history[-6:]
        ],
        "user_message": request.message,
        "user_setup": setup_payload,
        "proactive_insights": [ins.model_dump() for ins in insights],
        "conditions": conditions.model_dump(),
    }
    return (
        "Answer the user's question and optionally propose one saveable plan card:\n"
        f"{json.dumps(context)}"
    )


async def run_assistant_chat(
    *,
    request: AssistantChatRequest,
    conditions: ConditionsResponse,
    setup: UserSetup | None,
    gemini_api_key: str,
    primary_model: str = "",
    fallback_model: str = "",
) -> AssistantChatResponse:
    """Answer a conversational assistant request via Gemini or deterministic rules.

    Args:
        request: Validated user question and conversation history.
        conditions: Live or fallback environmental conditions snapshot.
        setup: Optional saved household setup.
        gemini_api_key: Google AI Studio API key.
        primary_model: Primary Gemini model identifier from config.
        fallback_model: Fallback Gemini model identifier from config.

    Returns:
        AssistantChatResponse with grounded reply, optional plan card, and chips.
    """
    gatekeeper_reply = _run_zero_token_gatekeeper(
        request=request,
        conditions=conditions,
        setup=setup,
    )
    if gatekeeper_reply is not None:
        return gatekeeper_reply

    day_type = resolve_day_type(request.day_type)
    intent = classify_assistant_intent(request.message, request.history)
    candidate_models = _build_candidate_models(primary_model, fallback_model)
    if not gemini_api_key.strip() or not candidate_models:
        return _build_deterministic_assistant_reply(
            request=request,
            conditions=conditions,
            setup=setup,
            day_type=day_type,
            intent=intent,
        )

    prompt = _build_assistant_prompt(
        request=request,
        conditions=conditions,
        setup=setup,
        day_type=day_type,
        intent=intent,
    )
    client = genai.Client(api_key=gemini_api_key.strip())
    config = types.GenerateContentConfig(
        system_instruction=_SYSTEM_INSTRUCTION,
        response_mime_type="application/json",
        response_schema=_GeminiAssistantDraft,
        temperature=0.3,
        max_output_tokens=1024,
    )

    for model_name in candidate_models:
        if is_model_in_cooldown(model_name):
            logger.info(
                "Skipping Assistant Gemini model '%s' (in 429 cooldown).",
                model_name,
            )
            continue
        try:
            response = await asyncio.wait_for(
                client.aio.models.generate_content(
                    model=model_name,
                    contents=prompt,
                    config=config,
                ),
                timeout=ASSISTANT_TIMEOUT_SECONDS,
            )
            raw_text = response.text
            if not raw_text:
                raise ValueError("Gemini returned an empty assistant response.")
            draft = _GeminiAssistantDraft.model_validate_json(raw_text)
            return _apply_assistant_guardrails(draft, conditions, setup, intent=intent)
        except Exception as exc:
            record_gemini_failure(model_name, exc, caller="Assistant")

    return _build_deterministic_assistant_reply(
        request=request,
        conditions=conditions,
        setup=setup,
        day_type=day_type,
        intent=intent,
    )
