"""Unit tests for the CPCB Indian NAQI calculator and WHO 2021 multiple."""

import pytest

from app.schemas.conditions import PollutantReadings
from app.services.naqi import calculate_naqi, get_naqi_category


@pytest.mark.parametrize(
    ("pm25", "expected_index", "expected_category"),
    [
        (0.0, 0, "Good"),
        (30.0, 50, "Good"),
        (45.0, 76, "Satisfactory"),
        (60.0, 100, "Satisfactory"),
        (75.0, 150, "Moderately Polluted"),
        (90.0, 200, "Moderately Polluted"),
        (105.0, 250, "Poor"),
        (120.0, 300, "Poor"),
        (185.0, 350, "Very Poor"),
        (250.0, 400, "Very Poor"),
        (315.0, 450, "Severe"),
        (380.0, 500, "Severe"),
        (650.0, 500, "Severe"),
    ],
)
def test_pm25_all_cpcb_bands_and_saturation(
    pm25: float,
    expected_index: int,
    expected_category: str,
) -> None:
    """Verify PM2.5 linear interpolation across all 6 CPCB bands and 500 cap."""
    result = calculate_naqi(PollutantReadings(pm2_5=pm25))
    assert result.index == expected_index
    assert result.category == expected_category
    assert result.dominant_pollutant == "pm2_5"
    assert result.who_pm25_multiple == round(pm25 / 15.0, 2)


def test_dominant_pollutant_selected_across_all_six_pollutants() -> None:
    """Verify max sub-index across PM2.5, PM10, NO2, SO2, CO, and O3 wins."""
    readings = PollutantReadings(
        pm2_5=45.0,  # Satisfactory (~76)
        pm10=300.0,  # Poor (250)
        no2=60.0,  # Satisfactory (~76)
        so2=20.0,  # Good (25)
        co_mg_m3=1.5,  # Satisfactory (~76)
        o3=75.0,  # Satisfactory (~76)
    )
    result = calculate_naqi(readings)
    assert result.dominant_pollutant == "pm10"
    assert result.index == 250
    assert result.category == "Poor"
    assert set(result.sub_indices.keys()) == {
        "pm2_5",
        "pm10",
        "no2",
        "so2",
        "co_mg_m3",
        "o3",
    }


def test_who_multiple_for_satisfactory_indian_aqi() -> None:
    """Verify Satisfactory Indian PM2.5 (60 ug/m3) is 4.0x WHO 24h guideline."""
    result = calculate_naqi(PollutantReadings(pm2_5=60.0))
    assert result.category == "Satisfactory"
    assert result.who_pm25_multiple == 4.0


def test_calculate_naqi_raises_when_all_pollutants_missing() -> None:
    """Verify ValueError is raised if no pollutant readings are provided."""
    with pytest.raises(ValueError, match="At least one pollutant reading"):
        calculate_naqi(PollutantReadings())


def test_get_naqi_category_boundaries() -> None:
    """Verify CPCB category boundaries."""
    assert get_naqi_category(50) == "Good"
    assert get_naqi_category(51) == "Satisfactory"
    assert get_naqi_category(100) == "Satisfactory"
    assert get_naqi_category(101) == "Moderately Polluted"
    assert get_naqi_category(200) == "Moderately Polluted"
    assert get_naqi_category(201) == "Poor"
    assert get_naqi_category(300) == "Poor"
    assert get_naqi_category(301) == "Very Poor"
    assert get_naqi_category(400) == "Very Poor"
    assert get_naqi_category(401) == "Severe"
