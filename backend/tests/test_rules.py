"""Unit tests for the deterministic air quality, cold-wave, and CO rules."""

from app.schemas.conditions import HourlyPm25Point
from app.services.rules import compute_hourly_windows, evaluate_safety_flags


def _sample_hourly_series(base_pm25: float, low_pm25: float) -> list[HourlyPm25Point]:
    """Build a 6-hour series with a clear best and worst 2-hour window."""
    return [
        HourlyPm25Point(time="2026-11-26T08:00", pm2_5=base_pm25 + 40.0, temp_c=14.0),
        HourlyPm25Point(time="2026-11-26T09:00", pm2_5=base_pm25 + 50.0, temp_c=15.0),
        HourlyPm25Point(time="2026-11-26T14:00", pm2_5=low_pm25, temp_c=22.0),
        HourlyPm25Point(time="2026-11-26T15:00", pm2_5=low_pm25, temp_c=23.0),
        HourlyPm25Point(time="2026-11-26T20:00", pm2_5=base_pm25, temp_c=16.0),
    ]


def test_severe_smog_delhi_rules() -> None:
    """Verify mandatory N95, sealed windows, and emergency numbers during smog."""
    series = _sample_hourly_series(base_pm25=220.0, low_pm25=140.0)
    hourly = compute_hourly_windows(series)
    assert hourly.best_outdoor_window is not None
    assert hourly.best_outdoor_window.start_time == "2026-11-26T14:00"
    assert hourly.worst_smog_window is not None
    assert hourly.worst_smog_window.start_time == "2026-11-26T08:00"

    flags = evaluate_safety_flags(
        naqi_index=360,
        current_pm25=210.0,
        temp_c=18.0,
        feels_like_c=17.5,
        hourly_window=hourly,
    )
    assert flags.mask_tier == "n95_mandatory"
    assert flags.cloth_mask_ineffective is True
    assert flags.ventilation_window == "keep_sealed_use_hepa"
    assert "HEPA" in flags.ventilation_guidance
    assert flags.cold_alert == "none"
    assert flags.co_heating_warning is False
    assert any("houseplants" in m.lower() for m in flags.myth_flags)
    assert any("112" in num for num in flags.emergency_numbers)


def test_clean_but_cold_shimla_winter_triggers_co_and_cold_alerts() -> None:
    """Verify clean-air cold cities still trigger cold-wave and CO safety rules."""
    series = _sample_hourly_series(base_pm25=20.0, low_pm25=12.0)
    hourly = compute_hourly_windows(series)
    flags = evaluate_safety_flags(
        naqi_index=35,
        current_pm25=18.0,
        temp_c=6.0,
        feels_like_c=3.2,
        hourly_window=hourly,
    )
    assert flags.mask_tier == "none"
    assert flags.cold_alert == "severe_cold"
    assert flags.co_heating_warning is True
    assert "2026-11-26T14:00 to 2026-11-26T15:00" in flags.ventilation_window
    assert any("angithi" in note.lower() for note in flags.co_safety_notes)
    assert any("bucket of water" in myth.lower() for myth in flags.myth_flags)
    assert any("1800-116-117" in num for num in flags.emergency_numbers)


def test_moderate_cold_bengaluru_evening_triggers_co_warning() -> None:
    """Verify temp <= 15 C triggers CO warning and moderate cold at feels_like <= 10."""
    series = _sample_hourly_series(base_pm25=70.0, low_pm25=40.0)
    hourly = compute_hourly_windows(series)
    flags = evaluate_safety_flags(
        naqi_index=135,
        current_pm25=65.0,
        temp_c=14.0,
        feels_like_c=9.8,
        hourly_window=hourly,
    )
    assert flags.mask_tier == "optional_sensitive"
    assert flags.cold_alert == "moderate_cold"
    assert flags.co_heating_warning is True
    assert "2026-11-26T14:00 to 2026-11-26T15:00" in flags.ventilation_window


def test_n95_recommended_band() -> None:
    """Verify NAQI 201-300 maps to n95_recommended."""
    hourly = compute_hourly_windows([])
    flags = evaluate_safety_flags(
        naqi_index=240,
        current_pm25=102.0,
        temp_c=22.0,
        feels_like_c=22.0,
        hourly_window=hourly,
    )
    assert flags.mask_tier == "n95_recommended"
    assert flags.ventilation_window == "keep_sealed_use_hepa"
