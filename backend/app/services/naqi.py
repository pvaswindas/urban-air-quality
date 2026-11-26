"""Deterministic Indian National Air Quality Index (NAQI) and WHO calculator."""

from app.schemas.conditions import NaqiResult, PollutantReadings

WHO_2021_PM25_24H_GUIDELINE = 15.0

_Breakpoint = tuple[float, float, int, int]

_PM25_BREAKPOINTS: tuple[_Breakpoint, ...] = (
    (0.0, 30.0, 0, 50),
    (30.0, 60.0, 51, 100),
    (60.0, 90.0, 101, 200),
    (90.0, 120.0, 201, 300),
    (120.0, 250.0, 301, 400),
    (250.0, 380.0, 401, 500),
)

_PM10_BREAKPOINTS: tuple[_Breakpoint, ...] = (
    (0.0, 50.0, 0, 50),
    (50.0, 100.0, 51, 100),
    (100.0, 250.0, 101, 200),
    (250.0, 350.0, 201, 300),
    (350.0, 430.0, 301, 400),
    (430.0, 510.0, 401, 500),
)

_NO2_BREAKPOINTS: tuple[_Breakpoint, ...] = (
    (0.0, 40.0, 0, 50),
    (40.0, 80.0, 51, 100),
    (80.0, 180.0, 101, 200),
    (180.0, 280.0, 201, 300),
    (280.0, 400.0, 301, 400),
    (400.0, 520.0, 401, 500),
)

_SO2_BREAKPOINTS: tuple[_Breakpoint, ...] = (
    (0.0, 40.0, 0, 50),
    (40.0, 80.0, 51, 100),
    (80.0, 380.0, 101, 200),
    (380.0, 800.0, 201, 300),
    (800.0, 1600.0, 301, 400),
    (1600.0, 2400.0, 401, 500),
)

_CO_BREAKPOINTS: tuple[_Breakpoint, ...] = (
    (0.0, 1.0, 0, 50),
    (1.0, 2.0, 51, 100),
    (2.0, 10.0, 101, 200),
    (10.0, 17.0, 201, 300),
    (17.0, 34.0, 301, 400),
    (34.0, 51.0, 401, 500),
)

_O3_BREAKPOINTS: tuple[_Breakpoint, ...] = (
    (0.0, 50.0, 0, 50),
    (50.0, 100.0, 51, 100),
    (100.0, 168.0, 101, 200),
    (168.0, 208.0, 201, 300),
    (208.0, 748.0, 301, 400),
    (748.0, 1000.0, 401, 500),
)

_POLLUTANT_TABLES: dict[str, tuple[_Breakpoint, ...]] = {
    "pm2_5": _PM25_BREAKPOINTS,
    "pm10": _PM10_BREAKPOINTS,
    "no2": _NO2_BREAKPOINTS,
    "so2": _SO2_BREAKPOINTS,
    "co_mg_m3": _CO_BREAKPOINTS,
    "o3": _O3_BREAKPOINTS,
}


def compute_sub_index(
    concentration: float,
    breakpoints: tuple[_Breakpoint, ...],
) -> int:
    """Compute a CPCB NAQI sub-index via piecewise linear interpolation.

    Args:
        concentration: Measured pollutant concentration in CPCB units.
        breakpoints: Ordered tuple of (c_low, c_high, i_low, i_high) bands.

    Returns:
        Integer sub-index clamped to [0, 500].
    """
    value = max(0.0, concentration)
    for idx, (c_low, c_high, i_low, i_high) in enumerate(breakpoints):
        is_first = idx == 0
        if (is_first and value <= c_high) or (c_low < value <= c_high):
            ratio = (value - c_low) / (c_high - c_low)
            raw_index = i_low + ratio * (i_high - i_low)
            return min(500, max(0, round(raw_index)))

    # Extrapolate above the final CPCB threshold and cap cleanly at 500.
    c_low, c_high, i_low, i_high = breakpoints[-1]
    ratio = (value - c_low) / (c_high - c_low)
    raw_index = i_low + ratio * (i_high - i_low)
    return min(500, max(0, round(raw_index)))


def get_naqi_category(index: int) -> str:
    """Map an integer NAQI score (0-500) to its official CPCB category.

    Args:
        index: Overall NAQI value.

    Returns:
        CPCB category label.
    """
    if index <= 50:
        return "Good"
    if index <= 100:
        return "Satisfactory"
    if index <= 200:
        return "Moderately Polluted"
    if index <= 300:
        return "Poor"
    if index <= 400:
        return "Very Poor"
    return "Severe"


def calculate_naqi(readings: PollutantReadings) -> NaqiResult:
    """Calculate overall Indian NAQI, dominant pollutant, and WHO PM2.5 multiple.

    Args:
        readings: Ambient pollutant concentrations.

    Returns:
        NaqiResult with overall index, category, sub-indices, and WHO ratio.

    Raises:
        ValueError: If no pollutant readings are available to compute NAQI.
    """
    sub_indices: dict[str, int] = {}
    for field_name, table in _POLLUTANT_TABLES.items():
        concentration = getattr(readings, field_name)
        if concentration is not None:
            sub_indices[field_name] = compute_sub_index(concentration, table)

    if not sub_indices:
        raise ValueError("At least one pollutant reading is required to compute NAQI.")

    dominant_pollutant = max(sub_indices, key=lambda key: sub_indices[key])
    overall_index = sub_indices[dominant_pollutant]
    category = get_naqi_category(overall_index)

    who_multiple: float | None = None
    if readings.pm2_5 is not None:
        who_multiple = round(max(0.0, readings.pm2_5) / WHO_2021_PM25_24H_GUIDELINE, 2)

    return NaqiResult(
        index=overall_index,
        category=category,
        dominant_pollutant=dominant_pollutant,
        sub_indices=sub_indices,
        who_pm25_multiple=who_multiple,
    )
