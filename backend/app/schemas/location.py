"""Pydantic schemas for forward place search and reverse geocoding."""

from pydantic import BaseModel


class LocationCandidate(BaseModel):
    """Forward geocoding search result candidate.

    Attributes:
        name: Primary locality or city name.
        area_name: Optional sub-locality or district name.
        admin1: State or administrative region, if available.
        country: Country name.
        lat: Latitude in decimal degrees.
        lon: Longitude in decimal degrees.
    """

    name: str
    area_name: str | None = None
    admin1: str | None = None
    country: str = "Unknown"
    lat: float
    lon: float


class ReverseLocationResponse(BaseModel):
    """Reverse geocoded neighborhood and city metadata for GPS coordinates.

    Attributes:
        area_name: Neighborhood or suburb name, if resolved.
        city: City or town name, or 'Current Location' on fallback.
        admin1: State or administrative region, if available.
        country: Country name.
        lat: Latitude in decimal degrees.
        lon: Longitude in decimal degrees.
    """

    area_name: str | None = None
    city: str
    admin1: str | None = None
    country: str = "Unknown"
    lat: float
    lon: float
