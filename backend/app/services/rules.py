"""Deterministic, evidence-backed air quality, cold-wave, and CO safety rules."""

from typing import Literal

from app.schemas.account import HouseholdMember, UserSetup
from app.schemas.conditions import (
    ConditionsResponse,
    HourlyPm25Point,
    HourlyWindow,
    PollutantReadings,
    SafetyFlags,
    TimeWindow,
    TomorrowOutlook,
    WeatherSnapshot,
)
from app.schemas.plan import (
    MemberAlert,
    MemberAlertStatus,
    PlanDayType,
    ProactiveInsight,
)
from app.services.naqi import calculate_naqi
from app.services.verdict import format_12h_time

VENTILATION_PM25_MAX_UG_M3 = 90.0
COLD_ALERT_MODERATE_C = 10.0
COLD_ALERT_SEVERE_C = 4.0
CO_HEATING_TEMP_THRESHOLD_C = 15.0


def compute_hourly_windows(hourly_points: list[HourlyPm25Point]) -> HourlyWindow:
    """Find the best and worst 2-hour outdoor windows from 24-hour forecasts.

    Args:
        hourly_points: Ordered hourly PM2.5 (and optional temperature) points.

    Returns:
        HourlyWindow containing the best outdoor window, worst smog window,
        and the 24-hour series.
    """
    if len(hourly_points) < 2:
        single_window: TimeWindow | None = None
        if len(hourly_points) == 1:
            pt = hourly_points[0]
            single_window = TimeWindow(
                start_time=pt.time,
                end_time=pt.time,
                avg_pm25=round(pt.pm2_5, 1),
                avg_temp_c=round(pt.temp_c, 1) if pt.temp_c is not None else None,
            )
        return HourlyWindow(
            best_outdoor_window=single_window,
            worst_smog_window=single_window,
            hourly_pm25_24h=hourly_points,
        )

    windows: list[TimeWindow] = []
    for idx in range(len(hourly_points) - 1):
        first = hourly_points[idx]
        second = hourly_points[idx + 1]
        avg_pm25 = round((first.pm2_5 + second.pm2_5) / 2.0, 1)
        avg_temp: float | None = None
        if first.temp_c is not None and second.temp_c is not None:
            avg_temp = round((first.temp_c + second.temp_c) / 2.0, 1)
        windows.append(
            TimeWindow(
                start_time=first.time,
                end_time=second.time,
                avg_pm25=avg_pm25,
                avg_temp_c=avg_temp,
            )
        )

    best_window = min(
        windows,
        key=lambda w: (
            w.avg_pm25,
            -(w.avg_temp_c if w.avg_temp_c is not None else 0.0),
        ),
    )
    worst_window = max(windows, key=lambda w: w.avg_pm25)

    return HourlyWindow(
        best_outdoor_window=best_window,
        worst_smog_window=worst_window,
        hourly_pm25_24h=hourly_points,
    )


def compute_tomorrow_outlook(
    hourly_48h: list[HourlyPm25Point],
    today_naqi: int,
) -> TomorrowOutlook | None:
    """Compute Today vs. Tomorrow comparison from a 48-hour PM2.5 forecast.

    Args:
        hourly_48h: Ordered hourly PM2.5 forecast series (up to 48 hours).
        today_naqi: Current observed or modelled CPCB NAQI score.

    Returns:
        TomorrowOutlook with 12-hour formatted windows, or None if fewer than
        2 tomorrow points are available.
    """
    tomorrow_points = hourly_48h[24:48]
    if len(tomorrow_points) < 2:
        return None

    today_points = hourly_48h[:24]
    if today_points:
        today_avg_pm25 = sum(pt.pm2_5 for pt in today_points) / len(today_points)
        today_ref_naqi = calculate_naqi(PollutantReadings(pm2_5=today_avg_pm25)).index
    else:
        today_ref_naqi = today_naqi

    tmr_avg_pm25 = sum(pt.pm2_5 for pt in tomorrow_points) / len(tomorrow_points)
    avg_naqi = calculate_naqi(PollutantReadings(pm2_5=tmr_avg_pm25)).index

    peak_point = max(tomorrow_points, key=lambda pt: pt.pm2_5)
    peak_naqi = calculate_naqi(PollutantReadings(pm2_5=peak_point.pm2_5)).index
    peak_time = format_12h_time(peak_point.time)

    tomorrow_windows = compute_hourly_windows(tomorrow_points)
    best_win = tomorrow_windows.best_outdoor_window
    if best_win is not None:
        best_window = (
            f"{format_12h_time(best_win.start_time)} – "
            f"{format_12h_time(best_win.end_time)}"
        )
    else:
        best_window = "2:00 PM – 3:00 PM"

    diff = avg_naqi - today_ref_naqi
    comparison: Literal["better", "similar", "worse"]
    if diff <= -15:
        comparison = "better"
        summary = (
            f"Tomorrow looks noticeably cleaner than today (avg NAQI ~{avg_naqi}), "
            f"with the best outdoor window around {best_window}."
        )
    elif diff >= 15 or peak_naqi >= max(today_ref_naqi + 40, 220):
        comparison = "worse"
        summary = (
            f"Tomorrow looks more polluted than today (peaking near NAQI {peak_naqi} "
            f"around {peak_time}) — shift outdoor plans to {best_window}."
        )
    else:
        comparison = "similar"
        summary = (
            f"Tomorrow looks similar to today (avg NAQI ~{avg_naqi}), "
            f"with the cleanest outdoor window around {best_window}."
        )

    return TomorrowOutlook(
        avg_naqi=avg_naqi,
        peak_naqi=peak_naqi,
        peak_time=peak_time,
        best_window=best_window,
        comparison=comparison,
        summary=summary,
    )


def _determine_mask_tier(
    naqi_index: int,
) -> Literal["none", "optional_sensitive", "n95_recommended", "n95_mandatory"]:
    """Map NAQI score to the recommended mask protection tier.

    Args:
        naqi_index: Overall CPCB NAQI score (0-500).

    Returns:
        Mask protection tier identifier.
    """
    if naqi_index <= 100:
        return "none"
    if naqi_index <= 200:
        return "optional_sensitive"
    if naqi_index <= 300:
        return "n95_recommended"
    return "n95_mandatory"


def _determine_cold_alert(
    feels_like_c: float,
) -> Literal["none", "moderate_cold", "severe_cold"]:
    """Determine cold-exposure alert tier from apparent temperature.

    Args:
        feels_like_c: Apparent temperature in degrees Celsius.

    Returns:
        Cold alert tier identifier.
    """
    if feels_like_c <= COLD_ALERT_SEVERE_C:
        return "severe_cold"
    if feels_like_c <= COLD_ALERT_MODERATE_C:
        return "moderate_cold"
    return "none"


def evaluate_safety_flags(
    *,
    naqi_index: int,
    current_pm25: float | None,
    temp_c: float,
    feels_like_c: float,
    hourly_window: HourlyWindow,
) -> SafetyFlags:
    """Derive deterministic safety flags from NAQI, PM2.5, forecast, and temperature.

    Args:
        naqi_index: Overall CPCB NAQI score (0-500).
        current_pm25: Current PM2.5 concentration in ug/m3, if available.
        temp_c: Current air temperature in degrees Celsius.
        feels_like_c: Current apparent temperature in degrees Celsius.
        hourly_window: 24-hour forecast and best/worst 2-hour outdoor windows.

    Returns:
        SafetyFlags with mask, ventilation, cold, CO, and myth-busting guidance.
    """
    mask_tier = _determine_mask_tier(naqi_index)
    cold_alert = _determine_cold_alert(feels_like_c)
    co_heating_warning = temp_c <= CO_HEATING_TEMP_THRESHOLD_C

    best_win = hourly_window.best_outdoor_window
    reference_pm25 = (
        best_win.avg_pm25
        if best_win is not None
        else (current_pm25 if current_pm25 is not None else 0.0)
    )

    if reference_pm25 <= VENTILATION_PM25_MAX_UG_M3:
        if best_win is not None:
            ventilation_window = f"{best_win.start_time} to {best_win.end_time}"
            readable_window = (
                f"{format_12h_time(best_win.start_time)} – "
                f"{format_12h_time(best_win.end_time)}"
            )
            ventilation_guidance = (
                f"Allow short cross-ventilation during {readable_window} "
                f"(forecast PM2.5 ~{best_win.avg_pm25} ug/m3)."
            )
        else:
            ventilation_window = "short_cross_ventilation"
            ventilation_guidance = (
                "Allow short cross-ventilation while outdoor PM2.5 is <= 90 ug/m3."
            )
    else:
        ventilation_window = "keep_sealed_use_hepa"
        ventilation_guidance = (
            "Keep windows sealed because outdoor PM2.5 exceeds 90 ug/m3. "
            "Use an ozone-free HEPA purifier or a DIY Corsi-Rosenthal box fan."
        )

    myth_flags: list[str] = [
        (
            "Cloth and surgical masks do not filter fine PM2.5; "
            "use a well-fitted N95/FFP2."
        ),
        "Indoor houseplants do not meaningfully reduce indoor PM2.5.",
    ]

    co_safety_notes: list[str] = []
    if co_heating_warning:
        co_safety_notes.extend(
            [
                "Never sleep in a closed room with a lit angithi, sigri, kangri, "
                "or unvented fuel heater.",
                "Vent gas geysers outdoors and ensure continuous airflow when "
                "operating fuel-burning appliances.",
            ]
        )
        myth_flags.extend(
            [
                "A bucket of water next to a lit angithi does NOT absorb carbon "
                "monoxide.",
                "Finger pulse oximeters cannot detect carbon monoxide poisoning.",
            ]
        )

    emergency_numbers: list[str] = []
    if naqi_index > 300 or cold_alert == "severe_cold" or co_heating_warning:
        emergency_numbers = [
            "112 (National Emergency)",
            "108 (Ambulance)",
            "1800-116-117 (AIIMS National Poisons Information Centre)",
        ]

    return SafetyFlags(
        mask_tier=mask_tier,
        cloth_mask_ineffective=True,
        ventilation_window=ventilation_window,
        ventilation_guidance=ventilation_guidance,
        cold_alert=cold_alert,
        co_heating_warning=co_heating_warning,
        co_safety_notes=co_safety_notes,
        myth_flags=myth_flags,
        emergency_numbers=emergency_numbers,
    )


_HIGH_RISK_CONDITIONS = {"asthma", "copd", "heart_condition", "pregnancy"}
_SENSITIVE_CONDITIONS = {"allergies_sinusitis", "migraines"}
_CO_GEAR_SOURCES = {"angithi_charcoal", "wood_stove"}


def _evaluate_member_alert(
    *,
    member: HouseholdMember,
    naqi_index: int,
    weather: WeatherSnapshot,
) -> MemberAlert:
    """Compute deterministic protection status and guidance for one member."""
    has_high_risk_cond = any(c in _HIGH_RISK_CONDITIONS for c in member.conditions)
    has_sensitive_cond = any(c in _SENSITIVE_CONDITIONS for c in member.conditions)
    is_infant = member.age_group == "infant"
    is_senior = member.age_group == "senior"
    is_child = member.age_group == "child"
    is_outdoor_worker = member.daily_role == "outdoor_worker"

    is_high_risk = has_high_risk_cond or is_infant or is_senior
    is_sensitive = is_child or has_sensitive_cond or is_outdoor_worker

    status: MemberAlertStatus
    if is_high_risk:
        if naqi_index > 200 or (is_infant and naqi_index > 150):
            status = "stay_indoors"
            guidance = (
                "Keep indoors with windows sealed and filtered air; "
                "avoid outdoor exertion."
            )
        elif naqi_index > 100:
            status = "caution" if is_infant else "mask_needed"
            guidance = (
                "Avoid outdoor peak-traffic hours and watch for breathing strain."
                if is_infant
                else "Limit outdoor time and wear a fitted N95/FFP2 mask outside."
            )
        elif naqi_index > 50:
            status = "caution"
            guidance = (
                "Air exceeds WHO 24-hour limits; keep outdoor activity light "
                "and monitor symptoms."
            )
        else:
            status = "safe"
            guidance = "Outdoor air is currently safe for normal routine."
    elif is_sensitive:
        if naqi_index > 300:
            status = "stay_indoors"
            guidance = "Avoid outdoor exposure; shift activity indoors with clean air."
        elif naqi_index > 150:
            status = "mask_needed"
            guidance = "Wear a fitted N95/FFP2 mask outdoors and shorten exertion."
        elif naqi_index > 100:
            status = "caution"
            guidance = "Prefer midday lower-pollution hours for outdoor time."
        else:
            status = "safe"
            guidance = "Air quality is acceptable for regular activities."
    else:
        if naqi_index > 300:
            status = "stay_indoors"
            guidance = "Stay indoors where possible; wear an N95 if stepping out."
        elif naqi_index > 200:
            status = "mask_needed"
            guidance = "Wear a well-fitted N95/FFP2 mask for commutes and errands."
        elif naqi_index > 100:
            status = "caution"
            guidance = "Reduce prolonged outdoor exertion during peak smog hours."
        else:
            status = "safe"
            guidance = "Conditions are safe for normal outdoor activities."

    if weather.is_cold_wave and status == "safe" and (is_senior or has_high_risk_cond):
        status = "caution"
        guidance = "Cold weather alert: layer warmly and avoid early-morning chill."

    return MemberAlert(
        member_name=member.name,
        relationship=member.relationship,
        status=status,
        guidance=guidance,
    )


def evaluate_household_alerts(
    *,
    naqi_index: int,
    pm2_5: float | None,
    weather: WeatherSnapshot,
    setup: UserSetup | None,
) -> list[MemberAlert]:
    """Derive per-member protection alerts from NAQI, weather, and UserSetup.

    Args:
        naqi_index: Current CPCB NAQI score (0-500).
        pm2_5: Current PM2.5 concentration in ug/m3, if available.
        weather: Current weather snapshot.
        setup: Optional saved UserSetup with household members.

    Returns:
        Ordered list of MemberAlert objects for each configured household member.
    """
    _ = pm2_5
    if setup is None or not setup.members:
        return []
    return [
        _evaluate_member_alert(
            member=member,
            naqi_index=naqi_index,
            weather=weather,
        )
        for member in setup.members
    ]


def apply_setup_safety_overrides(
    safety: SafetyFlags,
    setup: UserSetup | None,
    naqi_index: int,
) -> SafetyFlags:
    """Enforce deterministic CO and gear safety rules from UserSetup.

    Args:
        safety: Baseline deterministic SafetyFlags.
        setup: Optional saved UserSetup.
        naqi_index: Current CPCB NAQI score.

    Returns:
        Updated SafetyFlags incorporating home_gear and commute_mode rules.
    """
    if setup is None:
        return safety

    co_warning = safety.co_heating_warning
    co_notes = list(safety.co_safety_notes)
    myth_flags = list(safety.myth_flags)
    emergency_numbers = list(safety.emergency_numbers)

    has_combustion_gear = any(
        item in _CO_GEAR_SOURCES for item in setup.home_gear.heating_cooking
    )
    if has_combustion_gear and not co_warning:
        co_warning = True
        co_notes.extend(
            [
                "Never sleep in a closed room with a lit angithi, sigri, "
                "or wood stove due to fatal carbon monoxide risk.",
                "Ensure continuous cross-ventilation whenever burning solid fuel.",
            ]
        )
        myth_flags.extend(
            [
                "A bucket of water next to a lit angithi does NOT absorb carbon "
                "monoxide.",
                "Finger pulse oximeters cannot detect carbon monoxide poisoning.",
            ]
        )
        if not emergency_numbers:
            emergency_numbers = [
                "112 (National Emergency)",
                "108 (Ambulance)",
                "1800-116-117 (AIIMS National Poisons Information Centre)",
            ]

    is_two_wheeler = (
        setup.lifestyle.commute_mode == "two_wheeler"
        or "two_wheeler_helmet" in setup.home_gear.personal_gear
    )
    if is_two_wheeler and naqi_index > 200:
        helmet_note = (
            "Standard two-wheeler helmets and cloth balaclavas do not filter "
            "PM2.5; wear a fitted N95 underneath."
        )
        if helmet_note not in myth_flags:
            myth_flags.append(helmet_note)

    return safety.model_copy(
        update={
            "co_heating_warning": co_warning,
            "co_safety_notes": co_notes,
            "myth_flags": myth_flags,
            "emergency_numbers": emergency_numbers,
        }
    )


def build_proactive_insights(
    conditions: ConditionsResponse,
    setup: UserSetup | None,
    day_type: PlanDayType,
) -> list[ProactiveInsight]:
    """Build grounded, non-preachy proactive environment, gear, and outlook tips.

    Args:
        conditions: Live or fallback environmental conditions snapshot.
        setup: Optional saved UserSetup with gear, places, and members.
        day_type: Active schedule context ('weekday' or 'weekend').

    Returns:
        Ordered list of ProactiveInsight recommendations.
    """
    insights: list[ProactiveInsight] = []
    naqi_index = conditions.naqi.index
    outlook = conditions.tomorrow_outlook

    if outlook is not None and (
        outlook.comparison == "worse" or outlook.peak_naqi > max(naqi_index + 25, 200)
    ):
        insights.append(
            ProactiveInsight(
                category="tomorrow_heads_up",
                title="Tomorrow's air heads-up",
                detail=outlook.summary,
                direct_impact=(
                    f"Planning outdoor errands around {outlook.best_window} "
                    "cuts peak fine-dust exposure tomorrow."
                ),
            )
        )

    has_hepa = setup is not None and ("hepa_purifier" in setup.home_gear.indoor_devices)
    if naqi_index >= 150 and not has_hepa:
        insights.append(
            ProactiveInsight(
                category="home_gear",
                title="Consider a bedroom HEPA purifier",
                detail=(
                    f"Outdoor air is at NAQI {naqi_index} "
                    f"({conditions.naqi.category}). Running an ozone-free HEPA "
                    "purifier in a closed bedroom keeps sleeping air much cleaner."
                ),
                direct_impact=(
                    "Seven to eight hours of cleaner overnight air helps airways "
                    "recover and reduces morning throat irritation."
                ),
            )
        )

    if setup is not None and naqi_index >= 201:
        venue_places = [
            p for p in setup.saved_places if p.category in {"gym", "school", "office"}
        ]
        if venue_places:
            labels = ", ".join(p.label for p in venue_places[:2])
            insights.append(
                ProactiveInsight(
                    category="place_environment",
                    title=f"Check indoor air at {labels}",
                    detail=(
                        f"Air is {conditions.naqi.category} (NAQI {naqi_index}). "
                        f"Check whether {labels} uses HEPA filtration or move intense "
                        "workouts to lower-pollution hours."
                    ),
                    direct_impact=(
                        "Deep breathing indoors without filtration draws fine dust "
                        "further into your lungs during workouts or long shifts."
                    ),
                )
            )

    if setup is not None:
        any_open_transit = any(m.open_to_public_transit for m in setup.members)
        two_wheeler_member = any(m.commute_mode == "two_wheeler" for m in setup.members)
        two_wheeler_lifestyle = setup.lifestyle.commute_mode == "two_wheeler"
        has_two_wheeler = two_wheeler_member or two_wheeler_lifestyle

        if any_open_transit and (day_type == "weekday" or naqi_index >= 101):
            insights.append(
                ProactiveInsight(
                    category="commute",
                    title="Optional enclosed-cabin commute",
                    detail=(
                        "If metro or AC bus works on your route today, enclosed "
                        "transit cabins reduce direct exposure to roadside exhaust."
                    ),
                    direct_impact=(
                        "Stepping out of open traffic fumes lowers inhaled PM2.5 "
                        "and NO2 during peak commute windows."
                    ),
                )
            )
        elif has_two_wheeler and naqi_index >= 201:
            insights.append(
                ProactiveInsight(
                    category="commute",
                    title="Two-wheeler commute protection",
                    detail=(
                        "Open two-wheeler rides place you close to tailpipes; if "
                        "metro or AC bus is convenient for longer trips it helps, "
                        "otherwise wear a fitted N95 under your helmet."
                    ),
                    direct_impact=(
                        "A sealed N95 blocks fine exhaust particles that standard "
                        "helmet visors and cloth scarves let straight through."
                    ),
                )
            )

    return insights
