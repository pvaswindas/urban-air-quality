"""Gemini-grounded daily routine planner with model and deterministic fallbacks."""

import asyncio
import json
import logging
import re

from google import genai
from google.genai import types

from app.schemas.account import UserSetup
from app.schemas.conditions import ConditionsResponse
from app.schemas.memory import SevenDaySummary
from app.schemas.plan import (
    GeminiPlanDraft,
    PlanRequest,
    PlanResponse,
    RiskLevelType,
    RoutineBlock,
)
from app.services.rules import evaluate_household_alerts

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
    "7. When `USER_SETUP` is provided, align routine blocks to the user's "
    "actual activities and wake/sleep schedule (shifting high-intensity outdoor "
    "activities out of worst smog hours into the best window), reference the "
    "exact gear and custom items they own, and include a concise plain-English "
    "`why_it_matters` explanation on every `RoutineBlock`."
)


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
    memory_summary: SevenDaySummary | None = None,
    setup: UserSetup | None = None,
) -> str:
    """Construct the grounded user prompt for Gemini.

    Args:
        request: User profile and preferences.
        conditions: Live or fallback environmental conditions.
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
        memory_section = (
            f"\nSEVEN_DAY_MEMORY:\n{json.dumps(compact_memory, indent=2)}\n"
        )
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
        setup_section = f"\nUSER_SETUP:\n{json.dumps(compact_setup, indent=2)}\n"

    return (
        "Generate a daily safety routine grounded in this data:\n\n"
        f"USER_PROFILE:\n{json.dumps(profile_payload, indent=2)}\n"
        f"{setup_section}"
        f"{memory_section}\n"
        f"CONDITIONS_JSON:\n{conditions.model_dump_json(indent=2)}\n"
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
    routine_blocks = list(draft.routine_blocks)
    if safety.mask_tier == "n95_mandatory":
        routine_blocks = [
            block.model_copy(update={"mask_required": True})
            if "indoor" not in block.activity.lower()
            else block
            for block in routine_blocks
        ]

    indoor_actions = list(draft.indoor_actions)
    myth_busters = list(draft.myth_busters)
    emergency_triggers = list(draft.emergency_triggers)

    has_co_risk = (
        safety.co_heating_warning or request.indoor_heating in _COMBUSTION_HEATING
    )
    if has_co_risk:
        co_warning = (
            "CO safety: Never sleep in a closed room with a lit angithi, "
            "sigri, wood stove, or unvented gas geyser; maintain cross-ventilation."
        )
        has_co_note = any(
            "co " in item.lower() or "angithi" in item.lower()
            for item in indoor_actions
        )
        if not has_co_note:
            indoor_actions.insert(0, co_warning)

        if not any("112" in item for item in emergency_triggers):
            emergency_triggers.append(
                "Call 112 (Emergency), 108 (Ambulance), or 1800-116-117 "
                "(AIIMS Poisons Centre) immediately for dizziness, confusion, "
                "chest pain, or severe breathlessness."
            )

    if _has_recovery_trigger(memory_summary):
        recovery_note = (
            "7-day exposure recovery: Prioritize indoor rest today and consult "
            "a doctor if cough or breathlessness persists."
        )
        if not any("doctor" in item.lower() for item in indoor_actions):
            indoor_actions.append(recovery_note)

    if not any("houseplant" in m.lower() for m in myth_busters):
        myth_busters.append(
            "Houseplants do not meaningfully lower indoor PM2.5; rely on "
            "source control, kitchen exhaust, or HEPA filtration."
        )

    return GeminiPlanDraft(
        summary=draft.summary,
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
    activities_label = (
        ", ".join(activities_list) if activities_list else "Commute & errands"
    )

    routine_blocks: list[RoutineBlock] = [
        RoutineBlock(
            time_label=worst_label,
            activity="Peak smog / morning hours",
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
        f"(feels like {weather.feels_like_c}°C). "
        f"Tailored for {request.persona} profile using deterministic safety rules."
    )

    return PlanResponse(
        conditions=conditions,
        summary=summary,
        routine_blocks=routine_blocks,
        indoor_actions=indoor_actions,
        myth_busters=list(safety.myth_flags),
        emergency_triggers=emergency_triggers,
        member_alerts=member_alerts,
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
    member_alerts = evaluate_household_alerts(
        naqi_index=conditions.naqi.index,
        pm2_5=conditions.pollutants.pm2_5,
        weather=conditions.weather,
        setup=setup,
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
        memory_summary=memory_summary,
        setup=setup,
    )
    client = genai.Client(api_key=gemini_api_key.strip())
    config = types.GenerateContentConfig(
        system_instruction=_SYSTEM_INSTRUCTION,
        response_mime_type="application/json",
        response_schema=GeminiPlanDraft,
        temperature=0.2,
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
                model_used=model_name,
                is_ai_fallback=False,
                disclaimer=MEDICAL_DISCLAIMER,
            )
        except Exception as exc:
            logger.warning(
                "Gemini model '%s' failed (%s); trying next candidate.",
                model_name,
                exc,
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
