"""Deterministic, evidence-backed air quality, cold-wave, and CO safety rules."""

from typing import Literal

from app.schemas.conditions import (
    HourlyPm25Point,
    HourlyWindow,
    SafetyFlags,
    TimeWindow,
)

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
            ventilation_guidance = (
                f"Allow short cross-ventilation during {ventilation_window} "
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
