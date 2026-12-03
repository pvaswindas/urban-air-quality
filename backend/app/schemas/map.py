"""Pydantic schemas for the cached Air Quality Map stations endpoint."""

from typing import Literal

from pydantic import BaseModel, Field

MapStationBand = Literal[
    "Good",
    "Satisfactory",
    "Moderate",
    "Poor",
    "Very Poor",
    "Severe",
]


class MapStation(BaseModel):
    """Ground air-quality monitoring station mapped onto the viewport."""

    id: int
    name: str
    lat: float
    lon: float
    pm2_5: float | None = None
    pm10: float | None = None
    naqi: int = Field(ge=0, le=500)
    category: MapStationBand
    distance_km: float = Field(ge=0.0)


class MapHeatmapPoint(BaseModel):
    """Single gridded Open-Meteo PM2.5 / CPCB NAQI point for area heatmap."""

    lat: float
    lon: float
    pm25: float = Field(ge=0.0)
    naqi: int = Field(ge=0, le=500)
    category: MapStationBand


class MapStationsResponse(BaseModel):
    """Normalized map stations payload returned by GET /api/v1/map/stations."""

    stations: list[MapStation] = Field(default_factory=list)
    heatmap_points: list[MapHeatmapPoint] = Field(default_factory=list)
    degraded: bool = False
    notice: str | None = None
    cached: bool = False
    grid_key: str
