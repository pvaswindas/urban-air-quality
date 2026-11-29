"""Pydantic schemas for Firebase Auth, rich V1 user setup, and accounts."""

from typing import Annotated, Literal

from pydantic import BaseModel, Field

from app.schemas.memory import SevenDaySummary
from app.schemas.plan import LanguageType

RelationshipType = Literal[
    "self",
    "partner",
    "child",
    "father",
    "mother",
    "parent",
    "grandparent",
    "brother",
    "sister",
    "relative",
    "elderly",
    "roommate",
    "friend",
    "colleague",
    "caregiver",
    "other",
]

AgeGroupType = Literal["infant", "child", "teen", "adult", "senior"]

HealthConditionType = Literal[
    "none",
    "asthma",
    "copd",
    "allergies_sinusitis",
    "heart_condition",
    "pregnancy",
    "migraines",
    "sensitive_eyes",
]

DailyRoleType = Literal[
    "wfh",
    "office_commuter",
    "outdoor_worker",
    "school_student",
    "infant_toddler",
    "runner_athlete",
    "homemaker",
    "retired",
]

IndoorDeviceType = Literal[
    "hepa_purifier",
    "ac_pm25_filter",
    "standard_split_ac",
    "desert_air_cooler",
    "kitchen_chimney_exhaust",
    "cross_ventilation",
    "humidifier",
    "dehumidifier",
    "indoor_aqi_monitor",
]

PersonalGearType = Literal[
    "n95_ffp2_mask",
    "n99_respirator",
    "cloth_surgical_mask",
    "car_hepa_filter",
    "two_wheeler_helmet",
]

HeatingCookingType = Literal[
    "lpg_png_stove",
    "induction",
    "electric_heater",
    "gas_geyser",
    "angithi_charcoal",
    "wood_stove",
    "incense_mosquito_coil",
]

LivingSetupType = Literal[
    "alone",
    "family",
    "with_kids",
    "with_elderly",
    "kids_and_parents",
    "roommates",
]

PetType = Literal["dog", "cat", "bird", "other"]

WorkModeType = Literal[
    "wfh",
    "office",
    "hybrid",
    "field_outdoor",
    "student",
    "homemaker",
]

CommuteModeType = Literal[
    "none",
    "two_wheeler",
    "auto_rickshaw",
    "car_ac",
    "public_transit",
    "walk_cycle",
]

MemberCommuteType = Literal[
    "none",
    "two_wheeler",
    "auto_rickshaw",
    "car_ac",
    "public_transit",
    "school_bus",
    "walk_cycle",
]

RoutineDayType = Literal["weekday", "weekend", "daily"]

PlaceCategoryType = Literal[
    "home",
    "office",
    "gym",
    "school",
    "college_daycare",
    "park",
    "cafe",
    "mall",
    "custom",
]


class MemberRoutine(BaseModel):
    """Per-member weekday, weekend, or daily recurring routine.

    Attributes:
        id: Client-generated routine identifier.
        name: Routine description (max 60 chars).
        day_type: Schedule applicability (weekday, weekend, or daily).
        preferred_time: Preferred start time in HH:MM format.
        duration_min: Duration in minutes (5-480).
        intensity: Physical exertion intensity.
        outdoor: True when performed outdoors.
        place_label: Optional linked place label (max 40 chars).
    """

    id: str
    name: str = Field(max_length=60)
    day_type: RoutineDayType = "daily"
    preferred_time: str = "07:30"
    duration_min: int = Field(default=45, ge=5, le=480)
    intensity: Literal["low", "moderate", "high"] = "moderate"
    outdoor: bool = True
    place_label: str | None = Field(default=None, max_length=40)


class HouseholdMember(BaseModel):
    """Individual household member profile and health sensitivities.

    Attributes:
        id: Client-generated member identifier.
        name: Member display name (max 50 chars).
        relationship: Relationship to the primary user.
        age_group: Coarse age bracket.
        age: Optional exact age in years (0-120).
        conditions: Respiratory or cardiovascular conditions.
        daily_role: Primary daily routine role.
        commute_mode: Primary transport mode for this member.
        open_to_public_transit: Whether member is open to transit suggestions.
        routines: Per-member weekday/weekend/daily routines (max 6).
    """

    id: str
    name: str = Field(max_length=50)
    relationship: RelationshipType
    age_group: AgeGroupType
    age: int | None = Field(default=None, ge=0, le=120)
    conditions: list[HealthConditionType] = Field(default_factory=list)
    daily_role: DailyRoleType = "office_commuter"
    commute_mode: MemberCommuteType = "none"
    open_to_public_transit: bool = False
    routines: list[MemberRoutine] = Field(default_factory=list, max_length=6)


class HomeGearSetup(BaseModel):
    """Indoor air filtration, personal protective gear, and heating appliances.

    Attributes:
        indoor_devices: Indoor air quality and ventilation equipment.
        personal_gear: Outdoor respiratory and commute protection.
        heating_cooking: Active heating and cooking fuel sources.
        custom_items: User-defined custom gear items (max 10, max 60 chars each).
    """

    indoor_devices: list[IndoorDeviceType] = Field(default_factory=list)
    personal_gear: list[PersonalGearType] = Field(default_factory=list)
    heating_cooking: list[HeatingCookingType] = Field(default_factory=list)
    custom_items: list[Annotated[str, Field(max_length=60)]] = Field(
        default_factory=list,
        max_length=10,
    )


class LifestyleActivity(BaseModel):
    """Recurring daily activity with timing and exertion level.

    Attributes:
        id: Client-generated activity identifier.
        name: Activity description (max 60 chars).
        preferred_time: Preferred start time in HH:MM format.
        end_time: Optional end time in HH:MM format.
        duration_min: Duration in minutes (5-480).
        intensity: Physical exertion intensity.
        outdoor: True when performed outdoors.
        day_type: Schedule applicability (daily, weekday, or weekend).
        member_name: Optional household member name tied to this routine.
    """

    id: str
    name: str = Field(max_length=60)
    preferred_time: str = "07:30"
    end_time: str | None = None
    duration_min: int = Field(default=30, ge=5, le=480)
    intensity: Literal["low", "moderate", "high"] = "moderate"
    outdoor: bool = True
    day_type: RoutineDayType = "daily"
    member_name: str | None = Field(default=None, max_length=50)


class LifestyleSetup(BaseModel):
    """Household living mode, pets, work/commute pattern, and daily schedule.

    Attributes:
        living_setup: Household composition.
        pets: Pets living in the home (max 4).
        work_mode: Primary work or study arrangement.
        commute_mode: Primary transport mode.
        wake_time: Typical wake-up time (HH:MM).
        sleep_time: Typical bedtime (HH:MM).
        activities: Recurring daily activities (max 8).
    """

    living_setup: LivingSetupType = "alone"
    pets: list[PetType] = Field(default_factory=list, max_length=4)
    work_mode: WorkModeType = "office"
    commute_mode: CommuteModeType = "none"
    wake_time: str = "07:00"
    sleep_time: str = "23:00"
    activities: list[LifestyleActivity] = Field(default_factory=list, max_length=8)


class SavedPlace(BaseModel):
    """Saved location with optional typical occupancy window.

    Attributes:
        id: Client-generated place identifier.
        label: Short place label (max 40 chars).
        category: Place category.
        city: City name (max 80 chars).
        area_name: Optional neighbourhood or locality (max 100 chars).
        lat: Latitude in decimal degrees (-90 to 90).
        lon: Longitude in decimal degrees (-180 to 180).
        typical_start: Optional typical arrival time (HH:MM).
        typical_end: Optional typical departure time (HH:MM).
        is_default: True when this place is the user's primary default location.
    """

    id: str
    label: str = Field(max_length=40)
    category: PlaceCategoryType = "home"
    city: str = Field(max_length=80)
    area_name: str | None = Field(default=None, max_length=100)
    lat: float = Field(ge=-90.0, le=90.0)
    lon: float = Field(ge=-180.0, le=180.0)
    typical_start: str | None = None
    typical_end: str | None = None
    is_default: bool = False


class SavedPlaceCreate(BaseModel):
    """Request payload for creating or updating a SavedPlace.

    Attributes:
        id: Optional client-provided ID (auto-generated if omitted).
        label: Short place label (max 40 chars).
        category: Place category.
        city: City name (max 80 chars).
        area_name: Optional neighbourhood or locality (max 100 chars).
        lat: Latitude in decimal degrees (-90 to 90).
        lon: Longitude in decimal degrees (-180 to 180).
        typical_start: Optional typical arrival time (HH:MM).
        typical_end: Optional typical departure time (HH:MM).
        is_default: True to mark this place as the primary default location.
    """

    id: str | None = None
    label: str = Field(max_length=40)
    category: PlaceCategoryType = "home"
    city: str = Field(max_length=80)
    area_name: str | None = Field(default=None, max_length=100)
    lat: float = Field(ge=-90.0, le=90.0)
    lon: float = Field(ge=-180.0, le=180.0)
    typical_start: str | None = None
    typical_end: str | None = None
    is_default: bool = False


class UserSetup(BaseModel):
    """Rich V1 household, gear, lifestyle, and saved-places setup.

    Attributes:
        display_name: Optional user display name (max 60 chars).
        language: Preferred response language.
        members: Household members (max 12).
        home_gear: Indoor devices, personal gear, and heating/cooking setup.
        lifestyle: Living mode, work/commute pattern, and activities.
        saved_places: Saved locations (max 10).
        updated_at: UTC ISO-8601 timestamp when last updated.
    """

    display_name: str | None = Field(default=None, max_length=60)
    language: LanguageType = "en"
    members: list[HouseholdMember] = Field(default_factory=list, max_length=12)
    home_gear: HomeGearSetup = Field(default_factory=HomeGearSetup)
    lifestyle: LifestyleSetup = Field(default_factory=LifestyleSetup)
    saved_places: list[SavedPlace] = Field(default_factory=list, max_length=10)
    updated_at: str | None = None


class AccountResponse(BaseModel):
    """Account state returned by /api/v1/account/me and /setup.

    Attributes:
        user_id: Authenticated Firebase UID or prefixed guest identifier.
        is_authenticated: True when authenticated via Firebase Google Sign-In.
        setup: Rich V1 UserSetup, if saved.
        summary: Aggregated 7-day exposure and symptom summary.
    """

    user_id: str
    is_authenticated: bool
    setup: UserSetup | None = None
    summary: SevenDaySummary


class AuthConfigResponse(BaseModel):
    """Public Web SDK & support configuration returned by GET /api/v1/auth/config.

    Attributes:
        enabled: True only when all four Firebase web config fields are non-empty.
        api_key: Public Firebase Web API key.
        auth_domain: Firebase Auth domain.
        project_id: Firebase project ID.
        app_id: Firebase Web App ID.
        contact_email: Optional public support email address.
    """

    enabled: bool
    api_key: str
    auth_domain: str
    project_id: str
    app_id: str
    contact_email: str = ""


class MigrateGuestRequest(BaseModel):
    """Request payload for migrating guest data into a signed-in account.

    Attributes:
        guest_id: Raw anonymous guest device ID (without 'guest_' prefix).
    """

    guest_id: str = Field(min_length=24, max_length=64)


class PlaceTimelineStop(BaseModel):
    """Single stop in the user's multi-place daily air quality timeline.

    Attributes:
        place_id: SavedPlace identifier.
        label: Place display label (e.g. Home, Office).
        category: Place category.
        city: City name.
        time_window: Formatted 12-hour visiting window or 'Now'.
        naqi: Expected or current CPCB NAQI score (0-500).
        naqi_category: Official CPCB NAQI category label.
        pm2_5: Expected or current PM2.5 concentration (ug/m3).
        temp_c: Expected or current temperature in degrees Celsius.
        mask_needed: True when N95/FFP2 protection is advised for this stop.
        guidance: Concise 1-line guidance for this place and time window.
    """

    place_id: str
    label: str
    category: str
    city: str
    time_window: str
    naqi: int = Field(ge=0, le=500)
    naqi_category: str
    pm2_5: float
    temp_c: float
    mask_needed: bool
    guidance: str


class TravelAlert(BaseModel):
    """Contextual travel comparison when live GPS is >30 km away from Home.

    Attributes:
        away_from_home: True when user is >30 km from their saved Home place.
        home_label: Label of the saved Home place.
        home_city: City of the saved Home place.
        home_naqi: Current NAQI at Home.
        current_naqi: Current NAQI at the user's live location.
        distance_km: Great-circle distance from Home in km.
        summary: Plain-English comparison between current location and Home.
    """

    away_from_home: bool
    home_label: str
    home_city: str
    home_naqi: int = Field(ge=0, le=500)
    current_naqi: int = Field(ge=0, le=500)
    distance_km: float
    summary: str


class TimelineResponse(BaseModel):
    """Response payload for GET /api/v1/account/timeline.

    Attributes:
        stops: Chronologically sorted air quality stops across saved places.
        travel_alert: Optional travel alert when away from saved Home.
    """

    stops: list[PlaceTimelineStop] = Field(default_factory=list)
    travel_alert: TravelAlert | None = None
