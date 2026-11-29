"""Gemini-grounded daily routine planner with model and deterministic fallbacks."""

import asyncio
import json
import logging
import re
from datetime import UTC, datetime, timedelta, timezone

from google import genai
from google.genai import types

from app.schemas.account import UserSetup
from app.schemas.conditions import ConditionsResponse
from app.schemas.memory import SevenDaySummary
from app.schemas.plan import (
    GeminiPlanDraft,
    PlanDayType,
    PlanRequest,
    PlanResponse,
    RiskLevelType,
    RoutineBlock,
)
from app.services.rules import build_proactive_insights, evaluate_household_alerts

logger = logging.getLogger(__name__)

GEMINI_TIMEOUT_SECONDS = 15.0
DETERMINISTIC_FALLBACK_MODEL = "deterministic-fallback"

MEDICAL_DISCLAIMER = (
    "Not medical advice. VayuSaathi provides environmental and general safety "
    "guidance only. Consult a qualified doctor for active breathing symptoms, "
    "pregnancy, young children, or chronic lung or heart conditions."
)

_COMBUSTION_HEATING = {"angithi_charcoal", "wood_stove", "gas_geyser"}

_SYSTEM_INSTRUCTION = (
    "You are VayuSaathi, an India-first urban air quality and winter health "
    "assistant. Generate a practical, empathetic, evidence-backed daily safety "
    "routine strictly grounded in the provided JSON environmental conditions and "
    "user profile.\n"
    "NON-NEGOTIABLE SAFETY RULES:\n"
    "1. NEVER contradict the deterministic `safety` flags.\n"
    "2. If `mask_tier` is `n95_mandatory` or `n95_recommended`, NEVER recommend "
    "cloth or surgical masks or unmasked outdoor exercise.\n"
    "3. If `co_heating_warning` is true OR `indoor_heating` is "
    "`angithi_charcoal`, `wood_stove`, or `gas_geyser`, explicitly warn against "
    "sleeping with unvented combustion, debunk the 'bucket of water absorbs CO' "
    "myth, note that finger pulse oximeters do not detect CO, and include "
    "Indian emergency numbers 112, 108, and AIIMS 1800-116-117.\n"
    "4. Recommend forced-air kitchen exhaust during cooking and ozone-free HEPA "
    "or DIY Corsi-Rosenthal filtration when PM2.5 > 90 ug/m3. Never recommend "
    "houseplants for PM2.5 removal.\n"
    "5. Write user-facing text in the requested `language` (`en`, `hi` in "
    "Devanagari, or `hinglish`), while keeping JSON keys and `risk_level` enum "
    "values strictly in English.\n"
    "6. If `SEVEN_DAY_MEMORY` shows `severe_days >= 2` or respiratory symptoms "
    "(`cough` or `breathlessness`), prioritize indoor recovery, reduce "
    "outdoor exertion, and gently remind the user to consult a doctor if "
    "symptoms persist (without making a medical diagnosis).\n"
    "7. When `USER_SETUP` is provided, respect `active_day_type` (`weekday` vs "
    "`weekend`), `living_setup` (including `kids_and_parents`), `pets` (brief "
    "midday dog walks; keep bird cages away from open windows, kitchen fumes, "
    "and coils), `infant_toddler` strict protection, `sensitive_eyes` eyewear/"
    "rinsing, `auto_rickshaw` open-air exposure, and home gear (`desert_air_cooler` "
    "draws unfiltered outside air, `standard_split_ac` recirculates indoor air "
    "without HEPA filtration, `cloth_surgical_mask` needs upgrade to N95 on Poor+ "
    "days, and `incense_mosquito_coil` spikes bedroom PM2.5).\n"
    "8. Include a concrete `why_it_matters` direct-impact sentence on every "
    "`RoutineBlock`, attach `member_name` when targeting a specific member, and "
    "provide a realistic `trade_off` (e.g., shorter 20-minute window or indoor "
    "swap) whenever banning an outdoor routine is impractical. Never emit raw "
    "ISO timestamps in any text field; always use 12-hour times."
)

_IST = timezone(timedelta(hours=5, minutes=30))

_ISO_TIMESTAMP_RE = re.compile(
    r"\b\d{4}-\d{2}-\d{2}T(\d{2}:\d{2})(?::\d{2})?(?:\.\d+)?(?:[+-]\d{2}:\d{2}|Z)?\b"
)
VIGOROUS_OR_OUTDOOR_RE = re.compile(
    r"\b(?:run|running|jog|jogging|sprint|cycling|bike|biking|workout|"
    r"exercise|exercising|play|playing|walk|walking|outdoor|outdoors|outside)\b",
    re.IGNORECASE,
)
PROTECTIVE_MASK_RE = re.compile(
    r"\b(?:n95|ffp2|n99|respirator|indoor|indoors|inside)\b",
    re.IGNORECASE,
)
_PURELY_INDOOR_ACTIVITY_RE = re.compile(
    r"^\s*(?:indoor|indoors|home|sleep|rest|study|wfh)\b",
    re.IGNORECASE,
)
_MASK_NEGATION_RE = re.compile(
    r"\b(?:no|skip|without|avoid|omit|don't|do\s+not|never|needless|unnecessary)"
    r"\s+(?:a\s+|an\s+|any\s+|wearing\s+|to\s+wear\s+)?"
    r"(?:mask|n95|ffp2|respirator)\b"
    r"|\b(?:masks?|n95|ffp2)\s+(?:is|are)\s+(?:not\s+needed|unnecessary|optional)\b",
    re.IGNORECASE,
)
_UNMASKED_RE = re.compile(r"\bunmasked\b", re.IGNORECASE)
_SAFE_UNMASKED_PREFIX_RE = re.compile(
    r"\b(?:avoid|never|no|don't|do\s+not|stop)\s+(?:going\s+|being\s+)?$",
    re.IGNORECASE,
)

_CANONICAL_CO_WARNING = (
    "CO safety: Never sleep in a closed room with a lit angithi, "
    "sigri, wood stove, or unvented gas geyser; maintain cross-ventilation."
)
_CANONICAL_EMERGENCY_TRIGGER = (
    "Call 112 (Emergency), 108 (Ambulance), or 1800-116-117 "
    "(AIIMS Poisons Centre) immediately for dizziness, confusion, "
    "chest pain, or severe breathlessness."
)
_CANONICAL_RECOVERY_NOTE = (
    "7-day exposure recovery: Prioritize indoor rest today and consult "
    "a doctor if cough or breathlessness persists."
)
_CANONICAL_HOUSEPLANT_MYTH = (
    "Houseplants do not meaningfully lower indoor PM2.5; rely on "
    "source control, kitchen exhaust, or HEPA filtration."
)


def scrub_iso_times(text: str) -> str:
    """Replace any accidental ISO-8601 timestamps with 12-hour local times."""
    return _ISO_TIMESTAMP_RE.sub(lambda m: _format_12h_time(m.group(1)), text)


def contains_unsafe_mask_advice(text: str) -> bool:
    """Return True if text advises skipping N95/mask protection or going unmasked."""
    if _MASK_NEGATION_RE.search(text):
        return True
    for match in _UNMASKED_RE.finditer(text):
        prefix = text[max(0, match.start() - 30) : match.start()]
        if not _SAFE_UNMASKED_PREFIX_RE.search(prefix):
            return True
    return False


def resolve_day_type(requested: PlanDayType | None) -> PlanDayType:
    """Resolve explicit or current IST weekday/weekend schedule context."""
    if requested is not None:
        return requested
    ist_now = datetime.now(UTC).astimezone(_IST)
    return "weekend" if ist_now.weekday() >= 5 else "weekday"


def _naqi_to_risk_level(naqi_index: int) -> RiskLevelType:
    """Map CPCB NAQI score to a RoutineBlock risk level.

    Args:
        naqi_index: Overall NAQI value (0-500).

    Returns:
        Risk level literal.
    """
    if naqi_index <= 100:
        return "low"
    if naqi_index <= 200:
        return "moderate"
    if naqi_index <= 300:
        return "high"
    return "severe"


def _format_12h_time(raw_time: str) -> str:
    """Convert ISO or HH:MM time strings into human-readable 12-hour format."""
    match = re.search(r"(?:T|^)(\d{2}):(\d{2})", raw_time.strip())
    if match is None:
        return raw_time
    hour24 = int(match.group(1))
    minute = match.group(2)
    period = "PM" if hour24 >= 12 else "AM"
    hour12 = 12 if hour24 % 12 == 0 else hour24 % 12
    return f"{hour12}:{minute} {period}"


def _build_prompt(
    request: PlanRequest,
    conditions: ConditionsResponse,
    active_day_type: PlanDayType,
    memory_summary: SevenDaySummary | None = None,
    setup: UserSetup | None = None,
) -> str:
    """Construct the grounded user prompt for Gemini.

    Args:
        request: User profile and preferences.
        conditions: Live or fallback environmental conditions.
        active_day_type: Resolved weekday or weekend schedule context.
        memory_summary: Optional 7-day exposure and symptom summary.
        setup: Optional rich V1 UserSetup.

    Returns:
        Formatted prompt string embedding the conditions JSON.
    """
    profile_payload = {
        "persona": request.persona,
        "activities": request.activities,
        "indoor_heating": request.indoor_heating,
        "has_air_purifier": request.has_air_purifier,
        "language": request.language,
        "active_day_type": active_day_type,
    }
    memory_section = ""
    if memory_summary is not None and memory_summary.days_logged > 0:
        compact_memory = {
            "days_logged": memory_summary.days_logged,
            "avg_naqi": memory_summary.avg_naqi,
            "severe_days": memory_summary.severe_days,
            "mask_adherence_pct": memory_summary.mask_adherence_pct,
            "recent_symptoms": memory_summary.recent_symptoms,
        }
        memory_section = f"\nSEVEN_DAY_MEMORY:\n{json.dumps(compact_memory)}\n"
    setup_section = ""
    if setup is not None:
        compact_setup = {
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
                        if r.day_type in {"daily", active_day_type}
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
        setup_section = f"\nUSER_SETUP:\n{json.dumps(compact_setup)}\n"

    return (
        "Generate a daily safety routine grounded in this data:\n\n"
        f"USER_PROFILE:\n{json.dumps(profile_payload)}\n"
        f"{setup_section}"
        f"{memory_section}\n"
        f"CONDITIONS_JSON:\n{conditions.model_dump_json()}\n"
    )


def _has_recovery_trigger(memory_summary: SevenDaySummary | None) -> bool:
    """Return True if 7-day memory indicates severe exposure or respiratory symptoms."""
    if memory_summary is None or memory_summary.days_logged == 0:
        return False
    respiratory_symptoms = {"cough", "breathlessness"}
    return memory_summary.severe_days >= 2 or any(
        sym in respiratory_symptoms for sym in memory_summary.recent_symptoms
    )


def _apply_safety_guardrails(
    draft: GeminiPlanDraft,
    request: PlanRequest,
    conditions: ConditionsResponse,
    memory_summary: SevenDaySummary | None = None,
) -> GeminiPlanDraft:
    """Enforce deterministic safety invariants on AI-generated output.

    Args:
        draft: Parsed structured output from Gemini.
        request: Original user request.
        conditions: Grounding environmental conditions.
        memory_summary: Optional 7-day exposure and symptom summary.

    Returns:
        Guardrail-verified GeminiPlanDraft.
    """
    safety = conditions.safety
    is_mask_tier = safety.mask_tier in {"n95_recommended", "n95_mandatory"}
    routine_blocks: list[RoutineBlock] = []
    for block in draft.routine_blocks:
        clean_time = scrub_iso_times(block.time_label)
        clean_activity = scrub_iso_times(block.activity)
        clean_action = scrub_iso_times(block.action)
        clean_why = (
            scrub_iso_times(block.why_it_matters)
            if block.why_it_matters is not None
            else None
        )
        clean_trade_off = (
            scrub_iso_times(block.trade_off) if block.trade_off is not None else None
        )
        mask_required = block.mask_required

        is_purely_indoor = (
            bool(_PURELY_INDOOR_ACTIVITY_RE.search(clean_activity))
            and not bool(VIGOROUS_OR_OUTDOOR_RE.search(clean_activity))
            and not contains_unsafe_mask_advice(clean_action)
        )
        if is_mask_tier and not is_purely_indoor:
            mask_required = True
            if contains_unsafe_mask_advice(clean_action):
                clean_action = (
                    "Move activity indoors with filtered air, or wear a fitted "
                    "N95/FFP2 mask if stepping out."
                )
            elif VIGOROUS_OR_OUTDOOR_RE.search(
                clean_action
            ) and not PROTECTIVE_MASK_RE.search(clean_action):
                clean_action = (
                    f"{clean_action} Wear a fitted N95/FFP2 mask or shift indoors."
                )

        routine_blocks.append(
            block.model_copy(
                update={
                    "time_label": clean_time,
                    "activity": clean_activity,
                    "action": clean_action,
                    "mask_required": mask_required,
                    "why_it_matters": clean_why,
                    "trade_off": clean_trade_off,
                }
            )
        )

    indoor_actions = [scrub_iso_times(item) for item in draft.indoor_actions]
    myth_busters = [scrub_iso_times(item) for item in draft.myth_busters]
    emergency_triggers = [scrub_iso_times(item) for item in draft.emergency_triggers]

    has_co_risk = (
        safety.co_heating_warning or request.indoor_heating in _COMBUSTION_HEATING
    )
    if has_co_risk:
        if _CANONICAL_CO_WARNING not in indoor_actions:
            indoor_actions.insert(0, _CANONICAL_CO_WARNING)

        joined_emergency = " ".join(emergency_triggers)
        if not all(num in joined_emergency for num in ("112", "108", "1800-116-117")):
            emergency_triggers.append(_CANONICAL_EMERGENCY_TRIGGER)

    if (
        _has_recovery_trigger(memory_summary)
        and _CANONICAL_RECOVERY_NOTE not in indoor_actions
    ):
        indoor_actions.append(_CANONICAL_RECOVERY_NOTE)

    if _CANONICAL_HOUSEPLANT_MYTH not in myth_busters:
        myth_busters.append(_CANONICAL_HOUSEPLANT_MYTH)

    return GeminiPlanDraft(
        summary=scrub_iso_times(draft.summary),
        routine_blocks=routine_blocks,
        indoor_actions=indoor_actions,
        myth_busters=myth_busters,
        emergency_triggers=emergency_triggers,
    )


def build_deterministic_fallback_plan(
    request: PlanRequest,
    conditions: ConditionsResponse,
    memory_summary: SevenDaySummary | None = None,
    setup: UserSetup | None = None,
) -> PlanResponse:
    """Build a complete, safety-compliant PlanResponse without Gemini.

    Args:
        request: User profile and preferences.
        conditions: Live or fallback environmental conditions.
        memory_summary: Optional 7-day exposure and symptom summary.
        setup: Optional rich V1 UserSetup.

    Returns:
        PlanResponse marked with model_used='deterministic-fallback'.
    """
    active_day_type = resolve_day_type(request.day_type)
    naqi = conditions.naqi
    weather = conditions.weather
    safety = conditions.safety
    risk_level = _naqi_to_risk_level(naqi.index)
    mask_needed = safety.mask_tier in {"n95_recommended", "n95_mandatory"}
    member_alerts = evaluate_household_alerts(
        naqi_index=naqi.index,
        pm2_5=conditions.pollutants.pm2_5,
        weather=weather,
        setup=setup,
    )
    proactive_insights = build_proactive_insights(
        conditions=conditions,
        setup=setup,
        day_type=active_day_type,
    )

    best_win = conditions.hourly_window.best_outdoor_window
    worst_win = conditions.hourly_window.worst_smog_window

    best_label = (
        f"{_format_12h_time(best_win.start_time)} – "
        f"{_format_12h_time(best_win.end_time)}"
        if best_win is not None
        else "2:00 PM – 4:00 PM"
    )
    worst_label = (
        f"{_format_12h_time(worst_win.start_time)} – "
        f"{_format_12h_time(worst_win.end_time)}"
        if worst_win is not None
        else "7:00 AM – 9:00 AM"
    )

    setup_activities = (
        [act.name for act in setup.lifestyle.activities]
        if setup is not None and setup.lifestyle.activities
        else []
    )
    activities_list = setup_activities or request.activities
    default_activity_label = (
        "Weekend outdoor time & errands"
        if active_day_type == "weekend"
        else "Weekday commute & errands"
    )
    activities_label = (
        ", ".join(activities_list) if activities_list else default_activity_label
    )

    member_blocks: list[RoutineBlock] = []
    if setup is not None:
        for member in setup.members:
            matching = [
                r for r in member.routines if r.day_type in {"daily", active_day_type}
            ]
            for routine in matching[:2]:
                time_str = _format_12h_time(routine.preferred_time)
                needs_mask = mask_needed and routine.outdoor
                trade_off_text: str | None = None
                if routine.outdoor and naqi.index > 100:
                    if naqi.index > 200:
                        trade_off_text = (
                            f"If skipping {routine.name} is impractical, keep "
                            f"outdoor play to 20 minutes near {best_label} "
                            "with a fitted N95 or move active play indoors."
                        )
                    else:
                        trade_off_text = (
                            f"Keep {routine.name} brief (~20–25 min) or nudge it "
                            f"closer to {best_label} when dust dips."
                        )
                action_text = (
                    f"Shift {routine.name} indoors with filtered air."
                    if (routine.outdoor and naqi.index > 300)
                    else (
                        f"Wear a fitted N95/FFP2 for {routine.name} "
                        f"({routine.duration_min} min) and pace exertion."
                        if needs_mask
                        else (
                            f"Go ahead with {routine.name} "
                            f"({routine.duration_min} min) and monitor comfort."
                        )
                    )
                )
                member_blocks.append(
                    RoutineBlock(
                        time_label=time_str,
                        activity=routine.name,
                        risk_level="severe" if naqi.index > 300 else risk_level,
                        action=action_text,
                        mask_required=needs_mask,
                        why_it_matters=(
                            f"Aligning {routine.name} with cleaner air cuts "
                            f"{member.name}'s inhaled fine-dust load."
                        ),
                        member_name=member.name,
                        trade_off=trade_off_text,
                    )
                )

    outdoor_trade_off = (
        f"If errands cannot wait for {best_label}, combine stops into one "
        "short trip and wear a fitted N95 mask."
        if naqi.index > 100
        else None
    )

    baseline_blocks: list[RoutineBlock] = [
        RoutineBlock(
            time_label=worst_label,
            activity=(
                "Weekend morning peak haze"
                if active_day_type == "weekend"
                else "Peak smog / morning commute"
            ),
            risk_level="severe" if naqi.index > 300 else risk_level,
            action=(
                "Avoid strenuous outdoor activity; wear a well-fitted N95/FFP2 "
                "mask if stepping out."
                if mask_needed
                else "Keep morning outdoor errands brief and monitor symptoms."
            ),
            mask_required=mask_needed,
            why_it_matters=(
                "Temperature inversions trap particulate pollution near ground "
                "level during peak smog hours, increasing inhaled PM2.5 dose."
            ),
            trade_off=outdoor_trade_off,
        ),
        RoutineBlock(
            time_label=best_label,
            activity=activities_label,
            risk_level=risk_level,
            action=(
                f"Lowest-PM2.5 outdoor window (~{best_win.avg_pm25} ug/m3). "
                if best_win is not None
                else "Prefer midday hours for essential outdoor tasks. "
            )
            + (
                "Wear a fitted N95 mask."
                if mask_needed
                else "Safe for light outdoor activity."
            ),
            mask_required=mask_needed,
            why_it_matters=(
                "Midday solar warming lifts the boundary layer, temporarily "
                "dispersing surface PM2.5 to its lowest 24-hour level."
            ),
        ),
        RoutineBlock(
            time_label="Evening & overnight",
            activity=f"Indoor rest ({request.persona})",
            risk_level="high" if safety.co_heating_warning else risk_level,
            action=(
                "Keep windows sealed and run HEPA filtration."
                if safety.ventilation_window == "keep_sealed_use_hepa"
                else "Refresh indoor air briefly during the cleanest afternoon window."
            ),
            mask_required=False,
            why_it_matters=(
                "Controlling indoor PM2.5 sources and sealing out evening haze "
                "protects overnight respiratory recovery."
            ),
        ),
    ]
    routine_blocks = [*member_blocks[:3], *baseline_blocks]

    indoor_actions: list[str] = [
        safety.ventilation_guidance,
        "Run forced-air kitchen exhaust while frying or cooking to cut indoor PM2.5.",
    ]
    if request.has_air_purifier:
        indoor_actions.append(
            "Keep your HEPA air purifier running in bedrooms with doors closed."
        )
    else:
        indoor_actions.append(
            "Consider a DIY Corsi-Rosenthal box fan filter if indoor haze persists."
        )

    if setup is not None:
        indoor_devs = set(setup.home_gear.indoor_devices)
        if "desert_air_cooler" in indoor_devs and naqi.index >= 201:
            indoor_actions.append(
                "Pause desert air coolers during peak smog or pair with room "
                "filtration so unfiltered outdoor haze stays out."
            )
        if "standard_split_ac" in indoor_devs and "hepa_purifier" not in indoor_devs:
            indoor_actions.append(
                "Run your split AC in recirculation mode — it cools without "
                "removing PM2.5, so pair it with an ozone-free HEPA filter."
            )
        if (
            "incense_mosquito_coil" in setup.home_gear.heating_cooking
            and naqi.index >= 150
        ):
            indoor_actions.append(
                "Swap burning incense or mosquito coils for a liquid vaporizer "
                "on hazy nights to avoid indoor soot buildup."
            )
        if "bird" in setup.lifestyle.pets and naqi.index >= 150:
            indoor_actions.append(
                "Keep pet bird cages strictly away from open windows, kitchen "
                "fumes, and burning incense or mosquito coils."
            )

    has_co_risk = (
        safety.co_heating_warning or request.indoor_heating in _COMBUSTION_HEATING
    )
    if has_co_risk:
        indoor_actions.extend(safety.co_safety_notes)
        if not safety.co_safety_notes:
            indoor_actions.append(
                "Never sleep with a lit angithi, wood stove, or unvented gas "
                "geyser in a closed room due to fatal carbon monoxide risk."
            )

    if _has_recovery_trigger(memory_summary):
        indoor_actions.append(
            "7-day exposure recovery: Recent severe smog or respiratory "
            "symptoms logged — prioritize indoor recovery and consult a doctor "
            "if symptoms persist."
        )

    emergency_triggers = [
        "Seek urgent care for wheezing, chest tightness, dizziness, or confusion.",
        *(
            safety.emergency_numbers
            if safety.emergency_numbers
            else [
                "112 (National Emergency)",
                "108 (Ambulance)",
                "1800-116-117 (AIIMS National Poisons Information Centre)",
            ]
        ),
    ]

    who_text = (
        f" ({naqi.who_pm25_multiple}x WHO 24h guideline)"
        if naqi.who_pm25_multiple is not None
        else ""
    )
    summary = (
        f"{conditions.location.name} is currently at NAQI {naqi.index} "
        f"({naqi.category}){who_text} with {weather.temp_c}°C "
        f"(feels like {weather.feels_like_c}°C) on this {active_day_type} schedule."
    )

    return PlanResponse(
        conditions=conditions,
        summary=summary,
        routine_blocks=routine_blocks,
        indoor_actions=indoor_actions,
        myth_busters=list(safety.myth_flags),
        emergency_triggers=emergency_triggers,
        member_alerts=member_alerts,
        proactive_insights=proactive_insights,
        day_type=active_day_type,
        model_used=DETERMINISTIC_FALLBACK_MODEL,
        is_ai_fallback=True,
        disclaimer=MEDICAL_DISCLAIMER,
    )


def _build_candidate_models(
    primary_model: str,
    fallback_model: str,
) -> list[str]:
    """Build an ordered, deduplicated list of non-empty Gemini model IDs.

    Args:
        primary_model: Primary Gemini model identifier from config.
        fallback_model: Fallback Gemini model identifier from config.

    Returns:
        Ordered list of unique, non-empty model identifiers.
    """
    candidates: list[str] = []
    for model in (primary_model, fallback_model):
        cleaned = model.strip()
        if cleaned and cleaned not in candidates:
            candidates.append(cleaned)
    return candidates


async def generate_daily_plan(
    *,
    request: PlanRequest,
    conditions: ConditionsResponse,
    gemini_api_key: str,
    primary_model: str = "",
    fallback_model: str = "",
    memory_summary: SevenDaySummary | None = None,
    setup: UserSetup | None = None,
) -> PlanResponse:
    """Generate a Gemini-grounded daily plan with model and rule fallbacks.

    Args:
        request: User profile and preferences.
        conditions: Grounding environmental conditions.
        gemini_api_key: Google AI Studio API key.
        primary_model: Primary Gemini model identifier from environment config.
        fallback_model: Secondary Gemini model identifier from environment config.
        memory_summary: Optional 7-day exposure and symptom summary.
        setup: Optional rich V1 UserSetup.

    Returns:
        Grounded PlanResponse from the first succeeding Gemini model or
        deterministic fallback.
    """
    active_day_type = resolve_day_type(request.day_type)
    member_alerts = evaluate_household_alerts(
        naqi_index=conditions.naqi.index,
        pm2_5=conditions.pollutants.pm2_5,
        weather=conditions.weather,
        setup=setup,
    )
    proactive_insights = build_proactive_insights(
        conditions=conditions,
        setup=setup,
        day_type=active_day_type,
    )
    candidate_models = _build_candidate_models(primary_model, fallback_model)
    if not gemini_api_key.strip() or not candidate_models:
        logger.info(
            "GEMINI_API_KEY or Gemini models not configured; "
            "using deterministic fallback planner."
        )
        return build_deterministic_fallback_plan(
            request,
            conditions,
            memory_summary=memory_summary,
            setup=setup,
        )

    prompt = _build_prompt(
        request,
        conditions,
        active_day_type=active_day_type,
        memory_summary=memory_summary,
        setup=setup,
    )
    client = genai.Client(api_key=gemini_api_key.strip())
    config = types.GenerateContentConfig(
        system_instruction=_SYSTEM_INSTRUCTION,
        response_mime_type="application/json",
        response_schema=GeminiPlanDraft,
        temperature=0.2,
        max_output_tokens=1024,
    )

    for model_name in candidate_models:
        try:
            response = await asyncio.wait_for(
                client.aio.models.generate_content(
                    model=model_name,
                    contents=prompt,
                    config=config,
                ),
                timeout=GEMINI_TIMEOUT_SECONDS,
            )
            raw_text = response.text
            if not raw_text:
                raise ValueError("Gemini returned an empty response body.")

            draft = GeminiPlanDraft.model_validate_json(raw_text)
            guarded = _apply_safety_guardrails(
                draft, request, conditions, memory_summary=memory_summary
            )
            return PlanResponse(
                conditions=conditions,
                summary=guarded.summary,
                routine_blocks=guarded.routine_blocks,
                indoor_actions=guarded.indoor_actions,
                myth_busters=guarded.myth_busters,
                emergency_triggers=guarded.emergency_triggers,
                member_alerts=member_alerts,
                proactive_insights=proactive_insights,
                day_type=active_day_type,
                model_used="grounded-ai",
                is_ai_fallback=False,
                disclaimer=MEDICAL_DISCLAIMER,
            )
        except Exception as exc:
            logger.warning(
                "Gemini model '%s' failed (%s); trying next candidate.",
                model_name,
                type(exc).__name__,
            )

    logger.warning(
        "All configured Gemini models failed; returning deterministic fallback plan."
    )
    return build_deterministic_fallback_plan(
        request,
        conditions,
        memory_summary=memory_summary,
        setup=setup,
    )
