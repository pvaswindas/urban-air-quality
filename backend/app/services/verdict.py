"""Pure deterministic Quick Verdict engine for 1-tap activity decisions."""

import re

from app.schemas.account import UserSetup
from app.schemas.conditions import ConditionsResponse
from app.schemas.verdict import VerdictActivityType, VerdictLevelType, VerdictResponse

_ISO_TIME_RE = re.compile(r"T(\d{2}):(\d{2})")
_HHMM_RE = re.compile(r"^(\d{2}):(\d{2})$")
_RESPIRATORY_CONDITIONS = {"asthma", "copd", "allergies_sinusitis"}
_HIGH_RISK_CONDITIONS = {"asthma", "copd", "heart_condition", "pregnancy"}


def format_12h_time(raw_time: str) -> str:
    """Format an ISO-8601 timestamp or HH:MM string into 12-hour local time.

    Args:
        raw_time: Timestamp such as '2026-01-15T14:00' or '14:00'.

    Returns:
        12-hour formatted string such as '2:00 PM'.
    """
    match = _ISO_TIME_RE.search(raw_time) or _HHMM_RE.match(raw_time.strip())
    if match is None:
        return raw_time
    hour24 = int(match.group(1))
    minute = match.group(2)
    period = "PM" if hour24 >= 12 else "AM"
    hour12 = 12 if hour24 % 12 == 0 else hour24 % 12
    return f"{hour12}:{minute} {period}"


def _format_best_window(conditions: ConditionsResponse) -> str | None:
    """Format the 2-hour best outdoor window into 12-hour local time."""
    win = conditions.hourly_window.best_outdoor_window
    if win is None:
        return None
    return f"{format_12h_time(win.start_time)} – {format_12h_time(win.end_time)}"


def _build_gear_tip(
    *,
    activity: VerdictActivityType,
    naqi: int,
    setup: UserSetup | None,
    has_child_asthma: bool,
    has_high_risk: bool,
) -> str:
    """Build a concise gear and safety tip tailored to saved UserSetup."""
    indoor = set(setup.home_gear.indoor_devices) if setup else set()
    personal = set(setup.home_gear.personal_gear) if setup else set()
    sources = set(setup.home_gear.heating_cooking) if setup else set()
    pets = set(setup.lifestyle.pets) if setup else set()
    custom = setup.home_gear.custom_items if setup else []

    has_hepa = "hepa_purifier" in indoor or "ac_pm25_filter" in indoor
    has_cooler = "desert_air_cooler" in indoor
    has_coils = "incense_mosquito_coil" in sources
    has_n95 = "n95_ffp2_mask" in personal or "n99_respirator" in personal
    has_helmet = "two_wheeler_helmet" in personal

    if activity == "open_windows":
        if naqi > 150:
            if has_cooler:
                return (
                    "Keep windows closed and pause desert coolers during smog spikes "
                    "or pair with HEPA filtration, since coolers draw outdoor air in."
                )
            if "bird" in pets:
                return (
                    "Keep windows sealed and keep bird cages well away from windows, "
                    "kitchen fumes, and burning incense or coils."
                )
            if has_coils:
                return (
                    "Keep windows sealed and skip incense or mosquito coils tonight "
                    "to avoid trapping fine smoke inside bedrooms."
                )
            if has_hepa:
                return "Keep windows sealed and run your HEPA purifier on medium-high."
            return (
                "Keep windows closed; an ozone-free HEPA purifier or Corsi-Rosenthal "
                "fan helps indoors."
            )
        if "bird" in pets:
            return (
                "Ventilate briefly during midday hours while keeping bird cages away "
                "from open drafts, kitchen smoke, and incense."
            )
        if custom:
            return f"Keep indoor air fresh; {custom[0]} is ready if dust rises."
        return "Open opposite windows briefly for cross-ventilation, then close."

    if activity == "two_wheeler_commute":
        if naqi > 100:
            if has_helmet and has_n95:
                return "Wear your N95 mask snugly underneath your two-wheeler helmet."
            return (
                "Standard helmets and cloth scarves do not block PM2.5; wear a "
                "fitted N95/FFP2 underneath."
            )
        return "Use a visor helmet to block road dust; keep an N95 handy in traffic."

    if activity == "kids_outdoor_play":
        if has_child_asthma:
            if naqi > 100:
                return (
                    "Keep prescribed rescue inhaler nearby; shift play indoors with "
                    "filtered air if wheezing starts."
                )
            return (
                "Keep rescue inhaler accessible during outdoor play and watch for "
                "early coughing."
            )
        if naqi > 150:
            return (
                "Choose indoor active games instead; cloth masks do not protect "
                "during active play."
            )
        return "Hydrate well and bring kids indoors if roadside traffic builds."

    if activity == "go_for_run":
        if naqi > 200:
            if has_hepa:
                return (
                    "Switch to indoor bodyweight or treadmill training near your HEPA "
                    "purifier."
                )
            return "Move cardio indoors; heavy breathing in poor air strains lungs."
        if naqi > 100 or has_high_risk:
            return (
                "Dial back pace to light jogging and avoid main roads; stop if "
                "chest feels tight."
            )
        return "Great air for running; warm up well and stay hydrated."

    # evening_walk
    if naqi > 200:
        if "dog" in pets:
            return (
                "For dog walks, keep outings short during the cleanest midday window, "
                "wear a fitted N95, and wipe paws afterward."
            )
        if has_n95:
            return "Wear your fitted N95/FFP2 mask if you must step out briefly."
        return "Wear a well-fitted N95/FFP2 mask outdoors; skip cloth masks."
    if naqi > 100 and (has_high_risk or has_n95 or "dog" in pets):
        if "dog" in pets:
            return (
                "Take a shorter dog walk in quieter, tree-lined lanes during the "
                "cleanest hours and consider an N95 if sensitive."
            )
        return "Wear a fitted N95/FFP2 mask and stick to quieter, tree-lined lanes."
    if "dog" in pets:
        return "Comfortable conditions for a dog walk; stick to calmer, green lanes."
    return "Comfortable conditions for a walk; layer up if evening air cools."


def evaluate_quick_verdict(
    *,
    activity: VerdictActivityType,
    conditions: ConditionsResponse,
    setup: UserSetup | None = None,
) -> VerdictResponse:
    """Evaluate a 1-tap activity verdict deterministically without calling Gemini.

    Args:
        activity: Requested activity key.
        conditions: Live or fallback environmental conditions snapshot.
        setup: Optional saved UserSetup for household and gear personalization.

    Returns:
        VerdictResponse with go/modify/skip verdict, reason, best_window, and gear_tip.
    """
    naqi = conditions.naqi.index
    category = conditions.naqi.category
    pm25 = conditions.pollutants.pm2_5
    temp_c = conditions.weather.temp_c
    is_cold = conditions.weather.is_cold_wave
    best_window = _format_best_window(conditions)

    members = setup.members if setup else []
    has_child_asthma = any(
        m.age_group in {"infant", "child"}
        and any(c in _RESPIRATORY_CONDITIONS for c in m.conditions)
        for m in members
    )
    has_high_risk = any(
        m.age_group in {"infant", "senior"}
        or any(c in _HIGH_RISK_CONDITIONS for c in m.conditions)
        for m in members
    )

    pm25_note = (
        f"PM2.5 is {round(pm25)} µg/m³" if pm25 is not None else "PM2.5 is elevated"
    )
    metrics_phrase = (
        f"NAQI is {naqi} ({category}) with {pm25_note} at {round(temp_c)}°C."
    )

    verdict: VerdictLevelType
    headline: str
    reason: str

    if activity == "go_for_run":
        if naqi > 200:
            verdict = "skip"
            headline = "Skip outdoor running today"
            reason = (
                f"{metrics_phrase} High breathing rates during a run pull fine "
                "particles deep into the lungs."
            )
        elif naqi > 100 or (has_high_risk and naqi > 80):
            verdict = "modify"
            headline = "Keep your run short or move indoors"
            reason = (
                f"{metrics_phrase} Moderate pollution increases airway irritation "
                "during sustained cardio."
            )
        else:
            verdict = "go"
            headline = "Good conditions for an outdoor run"
            reason = f"{metrics_phrase} Air quality supports normal outdoor cardio."
    elif activity == "open_windows":
        if naqi > 200 or (pm25 is not None and pm25 > 90.0):
            verdict = "skip"
            headline = "Keep windows closed today"
            reason = (
                f"{metrics_phrase} Opening windows will pull outdoor fine particulate "
                "matter indoors."
            )
        elif naqi > 100 or (pm25 is not None and pm25 > 60.0) or temp_c <= 12.0:
            verdict = "modify"
            headline = "Ventilate briefly only in cleaner hours"
            reason = (
                f"{metrics_phrase} Limit cross-ventilation to 10–15 minutes when "
                "outdoor dust dips."
            )
        else:
            verdict = "go"
            headline = "Safe to open windows for fresh air"
            reason = (
                f"{metrics_phrase} Cross-ventilation will refresh indoor air safely."
            )
    elif activity == "two_wheeler_commute":
        if naqi > 300:
            verdict = "skip"
            headline = "Avoid two-wheeler travel if possible"
            reason = (
                f"{metrics_phrase} Roadside particulate levels are hazardous on an "
                "open two-wheeler."
            )
        elif naqi > 100 or is_cold:
            verdict = "modify"
            headline = "Ride with an N95 under your helmet"
            reason = (
                f"{metrics_phrase} Traffic exhaust and wind chill require respiratory "
                "and thermal protection."
            )
        else:
            verdict = "go"
            headline = "Safe for a two-wheeler commute"
            reason = f"{metrics_phrase} Ambient air is comfortable for riding."
    elif activity == "kids_outdoor_play":
        if naqi > 200 or (has_child_asthma and naqi > 150):
            verdict = "skip"
            headline = "Keep kids' play indoors today"
            reason = (
                f"{metrics_phrase} Children breathe faster per body weight and are "
                "more vulnerable to fine particles."
            )
        elif naqi > 100 or (has_child_asthma and naqi > 50):
            verdict = "modify"
            headline = (
                "Shorten play and watch for breathing strain"
                if has_child_asthma
                else "Keep outdoor play light and brief"
            )
            reason = (
                f"{metrics_phrase} Household respiratory sensitivity calls for shorter "
                "outdoor sessions."
                if has_child_asthma
                else f"{metrics_phrase} Prefer shaded, low-traffic play areas."
            )
        else:
            verdict = "go"
            headline = "Good time for kids to play outside"
            reason = f"{metrics_phrase} Air quality is safe for active outdoor play."
    else:  # evening_walk
        if naqi > 300:
            verdict = "skip"
            headline = "Skip the evening walk outdoors"
            reason = (
                f"{metrics_phrase} Evening inversion often traps smoke and dust near "
                "ground level."
            )
        elif naqi > 150 or (has_high_risk and naqi > 100):
            verdict = "modify"
            headline = "Take a shorter walk away from traffic"
            reason = (
                f"{metrics_phrase} Keep exertion gentle and avoid busy intersections."
            )
        else:
            verdict = "go"
            headline = "Good conditions for an evening walk"
            reason = f"{metrics_phrase} Air quality is suitable for a relaxed walk."

    gear_tip = _build_gear_tip(
        activity=activity,
        naqi=naqi,
        setup=setup,
        has_child_asthma=has_child_asthma,
        has_high_risk=has_high_risk,
    )

    return VerdictResponse(
        activity=activity,
        verdict=verdict,
        headline=headline,
        reason=reason,
        best_window=best_window,
        gear_tip=gear_tip,
    )
