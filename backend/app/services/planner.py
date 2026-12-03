"""Gemini-grounded daily routine planner with model and deterministic fallbacks."""

import asyncio
import json
import logging
import re
import time
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta, timezone

from google import genai
from google.genai import types

from app.schemas.account import UserSetup
from app.schemas.conditions import ConditionsResponse, TimeWindow
from app.schemas.memory import SevenDaySummary
from app.schemas.plan import (
    GeminiPlanDraft,
    PlanDayType,
    PlanRequest,
    PlanResponse,
    RiskLevelType,
    RoutineBlock,
)
from app.services.location import haversine_km
from app.services.naqi import calculate_naqi
from app.services.rules import (
    build_proactive_insights,
    evaluate_household_alerts,
    extract_local_hour,
)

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
    "provide a realistic `trade_off` whenever skipping is impractical. Never emit raw "
    "ISO timestamps in any text field; always use 12-hour times.\n"
    "9. WAKING-HOUR WINDOWS ONLY: NEVER recommend outdoor walks, commutes, "
    "errands, or cross-ventilation between 10:00 PM and 4:59 AM (no 12 AM - 4 AM "
    "slots). Keep general outdoor windows within 5:00 AM - 9:00 PM and indoor "
    "cross-ventilation within 6:00 AM - 8:00 PM. Ensure `why_it_matters` accurately "
    "matches the chosen time of day.\n"
    "10. USER-OWNED ROUTINES & EMPATHETIC GUIDANCE: Never display raw lat/lon "
    "coordinates as a city name. When `USER_ROUTINES` or member/lifestyle routines "
    "are present, build `routine_blocks` directly around the user's actual items and "
    "chosen times instead of inventing generic schedules. For Moderate/Poor slots, "
    "explain why that time carries risk, give concrete 'If you still go' precautions "
    "(N95/FFP2, calmer lanes, shorter duration), and optionally suggest a cleaner "
    "waking-hour alternative with why it helps and its direct health impact. For "
    "Very Poor/Severe slots, clearly advise avoiding or postponing if possible, and "
    "include an 'If you must step out' protection plan."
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


_COORDS_NAME_RE = re.compile(r"^-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?$")


@dataclass(frozen=True)
class _UnifiedRoutine:
    """Normalized user-owned routine item ready for deterministic evaluation."""

    name: str
    preferred_time: str
    end_time: str | None
    duration_min: int
    outdoor: bool
    intensity: str
    member_name: str | None = None


def _resolve_location_name(
    *,
    request: PlanRequest,
    conditions: ConditionsResponse,
    setup: UserSetup | None,
) -> str:
    """Resolve a human-readable city/area name, never returning raw coordinates."""
    loc = conditions.location
    raw_name = loc.name.strip()
    is_coords_name = bool(_COORDS_NAME_RE.match(raw_name)) or (
        raw_name.lower() == "current location" and loc.country == "Unknown"
    )
    if not is_coords_name and raw_name:
        if loc.area_name and loc.area_name.strip().lower() != raw_name.lower():
            return f"{loc.area_name.strip()}, {raw_name}"
        return raw_name

    if request.location_label is not None:
        label = request.location_label.strip()
        if (
            label
            and not _COORDS_NAME_RE.match(label)
            and label.lower() != "current location"
        ):
            return label[:80]

    if setup is not None and setup.saved_places:
        for place in setup.saved_places:
            if haversine_km(loc.lat, loc.lon, place.lat, place.lon) <= 5.0:
                if (
                    place.city.strip()
                    and place.city.strip().lower() != place.label.strip().lower()
                ):
                    return f"{place.label.strip()} · {place.city.strip()}"
                return place.city.strip() or place.label.strip()

    return "Your local area"


def _ensure_waking_window(
    window: TimeWindow | None,
    min_hour: int = 5,
    max_hour: int = 21,
) -> TimeWindow | None:
    """Return window only when both endpoints fit within [min_hour, max_hour]."""
    if window is None:
        return None
    start_h = extract_local_hour(window.start_time)
    end_h = extract_local_hour(window.end_time)
    if start_h is None or end_h is None:
        return None
    if min_hour <= start_h <= end_h <= max_hour:
        return window
    return None


def _describe_clean_hour_reason(hour: int | None) -> str:
    """Return an accurate meteorological explanation matching the selected hour."""
    if hour is not None and 5 <= hour < 11:
        return (
            "Morning air dispersion is steady before midday heat "
            "and heavy traffic build."
        )
    if hour is not None and 11 <= hour < 16:
        return (
            "Midday solar warming lifts the boundary layer, helping "
            "surface PM2.5 disperse."
        )
    if hour is not None and 16 <= hour <= 21:
        return (
            "Afternoon breeze helps clear daytime dust before cool "
            "evening air traps exhaust."
        )
    return "Choosing a cleaner daytime window lowers cumulative fine-particle exposure."


def _describe_peak_window(
    hour: int | None,
    is_weekend: bool,
) -> tuple[str, str]:
    """Return a peak-haze activity label and cause matching the chosen hour."""
    if hour is not None and 5 <= hour < 11:
        label = "Morning peak haze" if is_weekend else "Morning peak / commute"
        why = (
            "Cool morning air and early road traffic trap particulates near "
            "ground level, increasing inhaled PM2.5 dose."
        )
        return label, why
    if hour is not None and 11 <= hour < 16:
        return (
            "Midday dust peak",
            "Dry midday traffic and local dust spikes briefly raise street dust.",
        )
    if hour is not None and 16 <= hour <= 22:
        return (
            "Evening peak / return haze",
            "Evening cooling and heavy traffic trap exhaust near ground level, "
            "increasing inhaled PM2.5 dose.",
        )
    return (
        "Peak daytime haze",
        "Calm surface air and traffic raise particulate load during peak hours.",
    )


def _format_routine_time_label(
    preferred_time: str,
    end_time: str | None,
) -> str:
    """Format a user routine's start/end time window into 12-hour text."""
    start_str = _format_12h_time(preferred_time)
    if (
        end_time is not None
        and end_time.strip()
        and end_time.strip() != preferred_time.strip()
    ):
        return f"{start_str} – {_format_12h_time(end_time)}"
    return start_str


def _estimate_slot_metrics(
    *,
    conditions: ConditionsResponse,
    preferred_time: str,
    end_time: str | None,
) -> tuple[int, str, float]:
    """Estimate NAQI, category, and PM2.5 for the user's chosen routine hours."""
    from app.schemas.conditions import PollutantReadings

    start_h = extract_local_hour(preferred_time)
    end_h = extract_local_hour(end_time) if end_time else start_h
    if start_h is None:
        return (
            conditions.naqi.index,
            conditions.naqi.category,
            round(conditions.pollutants.pm2_5 or 0.0, 1),
        )
    effective_end_h = end_h if end_h is not None and end_h >= start_h else start_h
    matched_pm25: list[float] = []
    for pt in conditions.hourly_window.hourly_pm25_24h:
        hr = extract_local_hour(pt.time)
        if hr is not None and start_h <= hr <= effective_end_h:
            matched_pm25.append(pt.pm2_5)
    if not matched_pm25:
        return (
            conditions.naqi.index,
            conditions.naqi.category,
            round(conditions.pollutants.pm2_5 or 0.0, 1),
        )
    avg_pm25 = round(sum(matched_pm25) / len(matched_pm25), 1)
    # Compute CPCB NAQI for the matched forecast slot.
    naqi_res = calculate_naqi(PollutantReadings(pm2_5=avg_pm25))
    return naqi_res.index, naqi_res.category, avg_pm25


def _pick_waking_alternative(
    *,
    conditions: ConditionsResponse,
    chosen_start_hour: int | None,
    slot_pm25: float,
) -> TimeWindow | None:
    """Pick a cleaner waking-hour alternative (05:00-21:00) if one exists."""
    candidates: list[TimeWindow] = []
    for win in (
        conditions.hourly_window.morning_window
        if chosen_start_hour is not None and chosen_start_hour < 12
        else None,
        conditions.hourly_window.afternoon_evening_window
        if chosen_start_hour is not None and chosen_start_hour >= 14
        else None,
        conditions.hourly_window.best_outdoor_window,
    ):
        safe_win = _ensure_waking_window(win, 5, 21)
        if safe_win is not None:
            candidates.append(safe_win)

    best_alt = min(candidates, key=lambda w: w.avg_pm25) if candidates else None
    if best_alt is None:
        return None
    alt_start_h = extract_local_hour(best_alt.start_time)
    if (
        alt_start_h is not None
        and chosen_start_hour is not None
        and alt_start_h == chosen_start_hour
    ):
        return None
    if best_alt.avg_pm25 <= slot_pm25 * 0.85 or (slot_pm25 - best_alt.avg_pm25) >= 8.0:
        return best_alt
    return None


def _collect_user_routines(
    *,
    request: PlanRequest,
    setup: UserSetup | None,
    active_day_type: PlanDayType,
) -> list[_UnifiedRoutine]:
    """Collect user-owned daily routines from PlanRequest or saved UserSetup."""
    items: list[_UnifiedRoutine] = []
    seen_keys: set[tuple[str, str, str]] = set()

    def _add(item: _UnifiedRoutine) -> None:
        key = (
            item.name.strip().lower(),
            item.preferred_time.strip(),
            (item.member_name or "").strip().lower(),
        )
        if key not in seen_keys and item.name.strip():
            seen_keys.add(key)
            items.append(item)

    if setup is not None:
        for member in setup.members:
            matching = [
                r for r in member.routines if r.day_type in {"daily", active_day_type}
            ]
            for routine in matching[:3]:
                _add(
                    _UnifiedRoutine(
                        name=routine.name,
                        preferred_time=routine.preferred_time,
                        end_time=None,
                        duration_min=routine.duration_min,
                        outdoor=routine.outdoor,
                        intensity=routine.intensity,
                        member_name=member.name,
                    )
                )

    source_activities = (
        request.custom_routines
        if request.custom_routines is not None and len(request.custom_routines) > 0
        else (setup.lifestyle.activities if setup is not None else [])
    )
    for act in source_activities:
        day_ok = act.day_type in {"daily", active_day_type}
        if not day_ok:
            continue
        _add(
            _UnifiedRoutine(
                name=act.name,
                preferred_time=act.preferred_time,
                end_time=act.end_time,
                duration_min=act.duration_min,
                outdoor=act.outdoor,
                intensity=act.intensity,
                member_name=act.member_name,
            )
        )

    items.sort(key=lambda r: extract_local_hour(r.preferred_time) or 12)
    return items


def _build_user_routine_block(
    *,
    item: _UnifiedRoutine,
    conditions: ConditionsResponse,
    mask_needed_overall: bool,
    ventilation_label: str,
) -> RoutineBlock:
    """Evaluate a user-owned routine at its chosen time with empathetic guidance."""
    time_label = _format_routine_time_label(item.preferred_time, item.end_time)
    start_h = extract_local_hour(item.preferred_time)
    slot_naqi, slot_cat, slot_pm25 = _estimate_slot_metrics(
        conditions=conditions,
        preferred_time=item.preferred_time,
        end_time=item.end_time,
    )
    slot_risk = _naqi_to_risk_level(slot_naqi)
    needs_mask = item.outdoor and (slot_naqi > 150 or mask_needed_overall)

    if not item.outdoor:
        indoor_note = (
            f"Keep windows closed and run HEPA filtration during {item.name}."
            if conditions.safety.ventilation_window == "keep_sealed_use_hepa"
            else (
                f"Comfortable indoors for {item.name}; air out rooms briefly "
                f"around {ventilation_label}."
            )
        )
        return RoutineBlock(
            time_label=time_label,
            activity=item.name,
            risk_level="low" if slot_naqi <= 150 else slot_risk,
            action=indoor_note,
            mask_required=False,
            why_it_matters=(
                "Keeping indoor air cleaner during this routine cuts indoor "
                "fine-dust buildup."
            ),
            member_name=item.member_name,
            trade_off=None,
        )

    alt_win = _pick_waking_alternative(
        conditions=conditions,
        chosen_start_hour=start_h,
        slot_pm25=slot_pm25,
    )
    alt_label = (
        f"{_format_12h_time(alt_win.start_time)} – {_format_12h_time(alt_win.end_time)}"
        if alt_win is not None
        else None
    )
    alt_why = (
        _describe_clean_hour_reason(extract_local_hour(alt_win.start_time))
        if alt_win is not None
        else ""
    )

    if slot_naqi <= 100:
        cold_note = (
            " Layer warmly against the cool air."
            if conditions.weather.feels_like_c <= 14.0
            else ""
        )
        return RoutineBlock(
            time_label=time_label,
            activity=item.name,
            risk_level=slot_risk,
            action=(
                f"Good time for {item.name} around {time_label} — air is "
                f"{slot_cat.lower()} (NAQI ~{slot_naqi}). Keep a comfortable pace, "
                f"stay hydrated, and pick calmer lanes if dust-sensitive.{cold_note}"
            ),
            mask_required=False,
            why_it_matters=(
                "Cleaner air keeps exertion comfortable while avoiding heavy "
                "roadside dust."
            ),
            member_name=item.member_name,
            trade_off=None,
        )

    if slot_naqi <= 300:
        layer_tip = (
            " Wear warm layers and protect your throat from chill."
            if conditions.weather.feels_like_c <= 14.0
            else " Carry water and keep breathing steady."
        )
        action_text = (
            f"At {time_label}, air is {slot_cat.lower()} (NAQI ~{slot_naqi}), so "
            f"outdoor time or brisk movement increases fine-dust irritation. "
            f"If you still go: wear a fitted N95/FFP2 mask, use quieter back lanes "
            f"away from traffic, and keep outdoor time brief (~20–25 min).{layer_tip}"
        )
        trade_off_text = (
            f"Optional cleaner window: {alt_label} (expected "
            f"~{alt_win.avg_pm25} ug/m3). Why it helps: {alt_why} Health impact: "
            "Lower dust levels cut throat irritation and breathing fatigue."
            if alt_win is not None and alt_label is not None
            else (
                "To reduce exposure at your chosen time, combine stops into one "
                "shorter trip with a fitted N95/FFP2 mask."
            )
        )
        who_target = f"{item.member_name}'s " if item.member_name else ""
        return RoutineBlock(
            time_label=time_label,
            activity=item.name,
            risk_level=slot_risk,
            action=action_text,
            mask_required=needs_mask,
            why_it_matters=(
                f"Using an N95 and calmer routes during {who_target}{item.name} "
                "lowers deep-lung particulate load."
            ),
            member_name=item.member_name,
            trade_off=trade_off_text,
        )

    action_text = (
        f"Avoid or postpone {item.name} outdoors at {time_label} if possible — "
        f"air is {slot_cat.lower()} (NAQI ~{slot_naqi}), which heavily strains "
        "airways and heart even on short errands. If you must step out: wear a "
        "tightly fitted N95/FFP2 mask, minimize outdoor minutes, avoid brisk "
        "exertion, and rest indoors with filtered air afterward."
    )
    trade_off_text = (
        f"If flexible, consider shifting to {alt_label} (expected "
        f"~{alt_win.avg_pm25} ug/m3). Why it helps: {alt_why} Health impact: "
        "Cutting peak fine-dust exposure lowers airway strain, though a fitted "
        "N95 remains essential outside."
        if alt_win is not None and alt_label is not None
        else (
            "If you can move this indoors, keep doors/windows closed with HEPA "
            "filtration, or make one brief N95-protected trip."
        )
    )
    return RoutineBlock(
        time_label=time_label,
        activity=item.name,
        risk_level="severe",
        action=action_text,
        mask_required=True,
        why_it_matters=(
            "Severe haze irritates airways quickly; minimizing duration and "
            "sealing an N95 prevents heavy fine-dust inhalation."
        ),
        member_name=item.member_name,
        trade_off=trade_off_text,
    )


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
    resolved_place = _resolve_location_name(
        request=request,
        conditions=conditions,
        setup=setup,
    )
    user_routines = _collect_user_routines(
        request=request,
        setup=setup,
        active_day_type=active_day_type,
    )
    profile_payload = {
        "persona": request.persona,
        "location_label": resolved_place,
        "activities": request.activities,
        "indoor_heating": request.indoor_heating,
        "has_air_purifier": request.has_air_purifier,
        "language": request.language,
        "active_day_type": active_day_type,
    }
    routines_section = ""
    if user_routines:
        routines_section = (
            "\nUSER_ROUTINES:\n"
            + json.dumps(
                [
                    {
                        "name": r.name,
                        "preferred_time": r.preferred_time,
                        "end_time": r.end_time,
                        "outdoor": r.outdoor,
                        "member_name": r.member_name,
                    }
                    for r in user_routines
                ]
            )
            + "\n"
        )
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
        f"{routines_section}"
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

    location_label = _resolve_location_name(
        request=request,
        conditions=conditions,
        setup=setup,
    )
    resolved_conditions = (
        conditions.model_copy(
            update={
                "location": conditions.location.model_copy(
                    update={"name": location_label}
                )
            }
        )
        if _COORDS_NAME_RE.match(conditions.location.name.strip())
        else conditions
    )

    best_win = _ensure_waking_window(
        conditions.hourly_window.best_outdoor_window, 5, 21
    )
    worst_win = _ensure_waking_window(conditions.hourly_window.worst_smog_window, 5, 22)
    vent_win = _ensure_waking_window(
        conditions.hourly_window.ventilation_window_slot or best_win,
        6,
        20,
    )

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
    vent_label = (
        f"{_format_12h_time(vent_win.start_time)} – "
        f"{_format_12h_time(vent_win.end_time)}"
        if vent_win is not None
        else "2:00 PM – 3:30 PM"
    )

    user_routines = _collect_user_routines(
        request=request,
        setup=setup,
        active_day_type=active_day_type,
    )
    if user_routines:
        routine_blocks = [
            _build_user_routine_block(
                item=item,
                conditions=resolved_conditions,
                mask_needed_overall=mask_needed,
                ventilation_label=vent_label,
            )
            for item in user_routines
        ]
    else:
        default_activity_label = (
            "Weekend outdoor time & errands"
            if active_day_type == "weekend"
            else "Daytime commute & errands"
        )
        activities_label = (
            ", ".join(request.activities)
            if request.activities
            else default_activity_label
        )
        worst_hour = extract_local_hour(worst_win.start_time) if worst_win else 8
        best_hour = extract_local_hour(best_win.start_time) if best_win else 14
        peak_activity, peak_why = _describe_peak_window(
            worst_hour,
            is_weekend=(active_day_type == "weekend"),
        )
        clean_why = _describe_clean_hour_reason(best_hour)

        if naqi.index > 300:
            peak_action = (
                "Avoid or postpone outdoor errands if possible during peak haze. "
                "If you must step out: wear a tightly fitted N95/FFP2 mask, "
                "minimize time outside, and rest indoors with filtered air afterward."
            )
            outdoor_trade_off = (
                f"If flexible, consider shifting quick trips to {best_label} "
                f"(~{best_win.avg_pm25} ug/m3) — {clean_why} "
                "An N95 remains essential outside."
                if best_win is not None
                else "Keep essential stops combined into one brief N95 trip."
            )
            clean_action = (
                f"Cleaner daytime window (~{best_win.avg_pm25} ug/m3). Avoid lingering "
                "outside; if you must step out, wear a fitted N95/FFP2 mask."
                if best_win is not None
                else (
                    "Keep essential outdoor trips brief and wear a fitted "
                    "N95/FFP2 mask."
                )
            )
        elif naqi.index > 100:
            peak_action = (
                "Outdoor haze rises during this window. If you still go: wear a "
                "fitted N95/FFP2 mask, take quieter back lanes, and cap time outdoors."
                if mask_needed
                else "Air quality is moderate — keep vigorous outdoor effort lighter "
                "near busy roads and consider an N95 if sensitive."
            )
            outdoor_trade_off = (
                f"Optional cleaner window: {best_label} (~{best_win.avg_pm25} ug/m3). "
                f"{clean_why} Moving errands there cuts fine-dust exposure."
                if best_win is not None
                else "Combine errands into one brief trip and wear a fitted N95 mask."
            )
            clean_action = (
                f"Cleaner daytime window (~{best_win.avg_pm25} ug/m3). "
                if best_win is not None
                else "Prefer this cleaner daytime window for essential errands. "
            ) + (
                "If you step out, wear a fitted N95/FFP2 mask and stick to "
                "calmer streets."
                if mask_needed
                else (
                    "Comfortable for outdoor errands; pace strenuous effort "
                    "if sensitive."
                )
            )
        else:
            peak_action = (
                "Good time for errands and commutes; pick quieter lanes away from "
                "heavy road exhaust and stay hydrated."
            )
            outdoor_trade_off = None
            clean_action = (
                f"Cleanest daytime air window (~{best_win.avg_pm25} ug/m3) — great for "
                "walks, commutes, and outdoor plans."
                if best_win is not None
                else "Conditions are favorable for outdoor plans and commutes."
            )

        routine_blocks = [
            RoutineBlock(
                time_label=worst_label,
                activity=peak_activity,
                risk_level="severe" if naqi.index > 300 else risk_level,
                action=peak_action,
                mask_required=mask_needed,
                why_it_matters=peak_why,
                trade_off=outdoor_trade_off,
            ),
            RoutineBlock(
                time_label=best_label,
                activity=activities_label,
                risk_level=risk_level,
                action=clean_action,
                mask_required=mask_needed,
                why_it_matters=clean_why,
            ),
            RoutineBlock(
                time_label="Evening & overnight",
                activity=f"Indoor rest ({request.persona})",
                risk_level="high" if safety.co_heating_warning else risk_level,
                action=(
                    "Keep windows sealed and run HEPA filtration."
                    if safety.ventilation_window == "keep_sealed_use_hepa"
                    else (
                        "Keep sleeping areas calm; air out rooms earlier around "
                        f"{vent_label}."
                    )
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
        f"{location_label} is currently at NAQI {naqi.index} "
        f"({naqi.category}){who_text} with {weather.temp_c}°C "
        f"(feels like {weather.feels_like_c}°C) on this {active_day_type} schedule."
    )

    return PlanResponse(
        conditions=resolved_conditions,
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


GEMINI_FREE_TIER_FALLBACK_MODEL = "gemini-3.1-flash-lite"
GEMINI_429_COOLDOWN_SECONDS = 60.0
_MODEL_COOLDOWN_UNTIL: dict[str, float] = {}


def reset_gemini_cooldowns() -> None:
    """Clear per-model 429 cooldown state (used in tests)."""
    _MODEL_COOLDOWN_UNTIL.clear()


def is_model_in_cooldown(model_name: str) -> bool:
    """Return True if a model recently hit a 429 rate limit within cooldown."""
    until = _MODEL_COOLDOWN_UNTIL.get(model_name)
    if until is None:
        return False
    if time.monotonic() >= until:
        _MODEL_COOLDOWN_UNTIL.pop(model_name, None)
        return False
    return True


def record_gemini_failure(model_name: str, exc: Exception, *, caller: str) -> None:
    """Log the exact failure status/message and apply 429 cooldown if rate-limited."""
    status_code = getattr(exc, "status_code", None) or getattr(exc, "code", None)
    err_msg = str(exc).strip().replace("\n", " ")[:300]
    logger.warning(
        "%s Gemini call failed on model '%s' (status=%s, type=%s, detail=%s)",
        caller,
        model_name,
        status_code if status_code is not None else "n/a",
        type(exc).__name__,
        err_msg or "no details",
    )
    lower_err = err_msg.lower()
    if (
        status_code == 429
        or "429" in lower_err
        or "resource_exhausted" in lower_err
        or "quota" in lower_err
    ):
        _MODEL_COOLDOWN_UNTIL[model_name] = (
            time.monotonic() + GEMINI_429_COOLDOWN_SECONDS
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
    for model in (primary_model, fallback_model, GEMINI_FREE_TIER_FALLBACK_MODEL):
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
    use_llm: bool = False,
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
        use_llm: Whether to invoke Gemini instead of the deterministic engine.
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
    if not use_llm or not gemini_api_key.strip() or not candidate_models:
        logger.info(
            "Plan LLM disabled or GEMINI_API_KEY/models not configured; "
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
        if is_model_in_cooldown(model_name):
            logger.info("Skipping Gemini model '%s' (in 429 cooldown).", model_name)
            continue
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
            resolved_label = _resolve_location_name(
                request=request,
                conditions=conditions,
                setup=setup,
            )
            resolved_conditions = (
                conditions.model_copy(
                    update={
                        "location": conditions.location.model_copy(
                            update={"name": resolved_label}
                        )
                    }
                )
                if _COORDS_NAME_RE.match(conditions.location.name.strip())
                else conditions
            )
            clean_summary = guarded.summary
            if _COORDS_NAME_RE.match(conditions.location.name.strip()):
                clean_summary = clean_summary.replace(
                    conditions.location.name.strip(), resolved_label
                )
            return PlanResponse(
                conditions=resolved_conditions,
                summary=clean_summary,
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
            record_gemini_failure(model_name, exc, caller="Planner")

    logger.warning(
        "All configured Gemini models failed; returning deterministic fallback plan."
    )
    return build_deterministic_fallback_plan(
        request,
        conditions,
        memory_summary=memory_summary,
        setup=setup,
    )
