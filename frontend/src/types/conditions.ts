/** Geographic metadata resolved for a city or coordinate pair. */
export interface LocationInfo {
  name: string;
  lat: number;
  lon: number;
  country: string;
  admin1: string | null;
  area_name: string | null;
  sensor_distance_km: number | null;
}

/** Forward geocoding candidate from GET /api/v1/locations/search. */
export interface LocationCandidate {
  name: string;
  area_name: string | null;
  admin1: string | null;
  country: string;
  lat: number;
  lon: number;
}

/** Ambient pollutant concentrations in CPCB-compatible units. */
export interface PollutantReadings {
  pm2_5: number | null;
  pm10: number | null;
  no2: number | null;
  so2: number | null;
  co_mg_m3: number | null;
  o3: number | null;
}

/** Indian CPCB NAQI result and WHO 2021 comparison. */
export interface NaqiResult {
  index: number;
  category: string;
  dominant_pollutant: string;
  sub_indices: Record<string, number>;
  who_pm25_multiple: number | null;
}

/** Current meteorological conditions. */
export interface WeatherSnapshot {
  temp_c: number;
  feels_like_c: number;
  humidity_pct: number;
  wind_kph: number;
  wind_direction_deg?: number | null;
  is_cold_wave: boolean;
  weather_code: number | null;
}

/** Single hourly PM2.5 and temperature forecast point. */
export interface HourlyPm25Point {
  time: string;
  pm2_5: number;
  temp_c: number | null;
  wind_kph?: number | null;
}

/** Two-hour outdoor activity window summary. */
export interface TimeWindow {
  start_time: string;
  end_time: string;
  avg_pm25: number;
  avg_temp_c: number | null;
}

/** Today vs. tomorrow comparison derived from 48-hour forecast. */
export interface TomorrowOutlook {
  avg_naqi: number;
  peak_naqi: number;
  peak_time: string;
  best_window: string;
  comparison: 'better' | 'similar' | 'worse';
  summary: string;
}

/** 24-hour PM2.5 trend and optimal/worst outdoor windows. */
export interface HourlyWindow {
  best_outdoor_window: TimeWindow | null;
  worst_smog_window: TimeWindow | null;
  morning_window?: TimeWindow | null;
  afternoon_evening_window?: TimeWindow | null;
  ventilation_window_slot?: TimeWindow | null;
  hourly_pm25_24h: HourlyPm25Point[];
}

export type MaskTier =
  | 'none'
  | 'optional_sensitive'
  | 'n95_recommended'
  | 'n95_mandatory';

export type ColdAlertTier = 'none' | 'moderate_cold' | 'severe_cold';

/** Deterministic, evidence-backed safety flags. */
export interface SafetyFlags {
  mask_tier: MaskTier;
  cloth_mask_ineffective: boolean;
  ventilation_window: string;
  ventilation_guidance: string;
  cold_alert: ColdAlertTier;
  co_heating_warning: boolean;
  co_safety_notes: string[];
  myth_flags: string[];
  emergency_numbers: string[];
}

/** Complete response payload from GET /api/v1/conditions. */
export interface ConditionsResponse {
  location: LocationInfo;
  pollutants: PollutantReadings;
  naqi: NaqiResult;
  weather: WeatherSnapshot;
  hourly_window: HourlyWindow;
  tomorrow_outlook?: TomorrowOutlook | null;
  safety: SafetyFlags;
  data_sources: string[];
  fetched_at: string;
  is_fallback: boolean;
}

export type PersonaType =
  | 'general'
  | 'child'
  | 'elderly'
  | 'asthma_respiratory'
  | 'outdoor_worker'
  | 'runner_athlete';

export type IndoorHeatingType =
  | 'none'
  | 'electric_heater'
  | 'angithi_charcoal'
  | 'gas_geyser'
  | 'wood_stove';

export type LanguageType = 'en' | 'hi' | 'hinglish';

export type RiskLevelType = 'low' | 'moderate' | 'high' | 'severe';

export type PlanDayType = 'weekday' | 'weekend';

/** Request payload for POST /api/v1/plan. */
export interface PlanRequest {
  city?: string;
  lat?: number;
  lon?: number;
  location_label?: string | null;
  persona: PersonaType;
  activities: string[];
  custom_routines?: LifestyleActivity[];
  indoor_heating: IndoorHeatingType;
  has_air_purifier: boolean;
  language: LanguageType;
  user_id?: string;
  day_type?: PlanDayType;
}

/** Single time-slotted daily routine recommendation. */
export interface RoutineBlock {
  time_label: string;
  activity: string;
  risk_level: RiskLevelType;
  action: string;
  mask_required: boolean;
  why_it_matters?: string | null;
  member_name?: string | null;
  trade_off?: string | null;
}

export type ProactiveCategoryType =
  | 'tomorrow_heads_up'
  | 'home_gear'
  | 'place_environment'
  | 'commute';

/** Proactive, non-preachy suggestion grounded in outlook, places, and gear. */
export interface ProactiveInsight {
  category: ProactiveCategoryType;
  title: string;
  detail: string;
  direct_impact: string;
}

export type MemberAlertStatus =
  | 'safe'
  | 'caution'
  | 'mask_needed'
  | 'stay_indoors';

/** Per-member deterministic household protection alert. */
export interface MemberAlert {
  member_name: string;
  relationship: string;
  status: MemberAlertStatus;
  guidance: string;
}

/** Complete response payload from POST /api/v1/plan. */
export interface PlanResponse {
  conditions: ConditionsResponse;
  summary: string;
  routine_blocks: RoutineBlock[];
  indoor_actions: string[];
  myth_busters: string[];
  emergency_triggers: string[];
  member_alerts?: MemberAlert[];
  proactive_insights?: ProactiveInsight[];
  day_type?: PlanDayType;
  model_used: string;
  is_ai_fallback: boolean;
  disclaimer: string;
}

export type SymptomType =
  | 'none'
  | 'cough'
  | 'eye_irritation'
  | 'throat_irritation'
  | 'breathlessness'
  | 'fatigue'
  | 'headache';

/** Synced profile payload stored in Firestore or in-memory backend. */
export interface SyncedProfile {
  display_name: string | null;
  home_city: string;
  saved_cities: string[];
  persona: PersonaType;
  activities: string[];
  indoor_heating: IndoorHeatingType;
  has_air_purifier: boolean;
  language: LanguageType;
}

/** Daily exposure and symptom check-in request. */
export interface CheckInRequest {
  city: string;
  naqi: number;
  pm2_5: number;
  outdoor_minutes: number;
  wore_n95: boolean;
  symptoms: SymptomType[];
  notes?: string | null;
}

/** Stored daily check-in record. */
export interface CheckInRecord extends CheckInRequest {
  date_key: string;
  logged_at: string;
}

/** 7-day aggregated exposure and symptom summary. */
export interface SevenDaySummary {
  days_logged: number;
  avg_naqi: number | null;
  severe_days: number;
  mask_adherence_pct: number;
  recent_symptoms: string[];
  checkins: CheckInRecord[];
}

/** Response payload from /api/v1/memory/* endpoints. */
export interface MemoryResponse {
  user_id: string;
  storage_backend: 'firestore' | 'in_memory';
  profile: SyncedProfile | null;
  summary: SevenDaySummary;
}

/** Public Firebase Web SDK & support configuration from GET /api/v1/auth/config. */
export interface AuthConfigResponse {
  enabled: boolean;
  api_key: string;
  auth_domain: string;
  project_id: string;
  app_id: string;
  contact_email?: string;
}

export type RelationshipType =
  | 'self'
  | 'partner'
  | 'child'
  | 'father'
  | 'mother'
  | 'parent'
  | 'grandparent'
  | 'brother'
  | 'sister'
  | 'relative'
  | 'elderly'
  | 'roommate'
  | 'friend'
  | 'colleague'
  | 'caregiver'
  | 'other';

export type AgeGroupType = 'infant' | 'child' | 'teen' | 'adult' | 'senior';

export type HealthConditionType =
  | 'none'
  | 'asthma'
  | 'copd'
  | 'allergies_sinusitis'
  | 'heart_condition'
  | 'pregnancy'
  | 'migraines'
  | 'sensitive_eyes';

export type DailyRoleType =
  | 'wfh'
  | 'office_commuter'
  | 'outdoor_worker'
  | 'school_student'
  | 'infant_toddler'
  | 'runner_athlete'
  | 'homemaker'
  | 'retired';

export type IndoorDeviceType =
  | 'hepa_purifier'
  | 'ac_pm25_filter'
  | 'standard_split_ac'
  | 'desert_air_cooler'
  | 'kitchen_chimney_exhaust'
  | 'cross_ventilation'
  | 'humidifier'
  | 'dehumidifier'
  | 'indoor_aqi_monitor';

export type PersonalGearType =
  | 'n95_ffp2_mask'
  | 'n99_respirator'
  | 'cloth_surgical_mask'
  | 'car_hepa_filter'
  | 'two_wheeler_helmet';

export type HeatingCookingType =
  | 'lpg_png_stove'
  | 'induction'
  | 'electric_heater'
  | 'gas_geyser'
  | 'angithi_charcoal'
  | 'wood_stove'
  | 'incense_mosquito_coil';

export type LivingSetupType =
  | 'alone'
  | 'family'
  | 'with_kids'
  | 'with_elderly'
  | 'kids_and_parents'
  | 'roommates';

export type PetType = 'dog' | 'cat' | 'bird' | 'other';

export type WorkModeType =
  | 'wfh'
  | 'office'
  | 'hybrid'
  | 'field_outdoor'
  | 'student'
  | 'homemaker';

export type CommuteModeType =
  | 'none'
  | 'two_wheeler'
  | 'auto_rickshaw'
  | 'car_ac'
  | 'public_transit'
  | 'walk_cycle';

export type MemberCommuteType =
  | 'none'
  | 'two_wheeler'
  | 'auto_rickshaw'
  | 'car_ac'
  | 'public_transit'
  | 'school_bus'
  | 'walk_cycle';

export type RoutineDayType = 'weekday' | 'weekend' | 'daily';

export interface MemberRoutine {
  id: string;
  name: string;
  day_type: RoutineDayType;
  preferred_time: string;
  duration_min: number;
  intensity: 'low' | 'moderate' | 'high';
  outdoor: boolean;
  place_label?: string | null;
}

export interface HouseholdMember {
  id: string;
  name: string;
  relationship: RelationshipType;
  age_group: AgeGroupType;
  age?: number | null;
  conditions: HealthConditionType[];
  daily_role: DailyRoleType;
  commute_mode?: MemberCommuteType;
  open_to_public_transit?: boolean;
  routines?: MemberRoutine[];
}

export interface HomeGearSetup {
  indoor_devices: IndoorDeviceType[];
  personal_gear: PersonalGearType[];
  heating_cooking: HeatingCookingType[];
  custom_items: string[];
}

export interface LifestyleActivity {
  id: string;
  name: string;
  preferred_time: string;
  end_time?: string | null;
  duration_min: number;
  intensity: 'low' | 'moderate' | 'high';
  outdoor: boolean;
  day_type?: RoutineDayType;
  member_name?: string | null;
}

export interface LifestyleSetup {
  living_setup: LivingSetupType;
  pets?: PetType[];
  work_mode: WorkModeType;
  commute_mode: CommuteModeType;
  wake_time: string;
  sleep_time: string;
  activities: LifestyleActivity[];
}

export interface UserSetup {
  display_name?: string | null;
  language: LanguageType;
  members: HouseholdMember[];
  home_gear: HomeGearSetup;
  lifestyle: LifestyleSetup;
  saved_places: SavedPlace[];
  updated_at?: string | null;
}

/** Account response from /api/v1/account/me and /migrate-guest. */
export interface AccountResponse {
  user_id: string;
  is_authenticated: boolean;
  setup: UserSetup | null;
  summary: SevenDaySummary;
}

/** Reverse geocoded metadata from GET /api/v1/locations/reverse. */
export interface ReverseLocationResponse {
  area_name: string | null;
  city: string;
  admin1: string | null;
  country: string;
  lat: number;
  lon: number;
}

export type PlaceCategoryType =
  | 'home'
  | 'office'
  | 'gym'
  | 'school'
  | 'college_daycare'
  | 'park'
  | 'cafe'
  | 'mall'
  | 'custom';

/** Saved location persisted in UserSetup.saved_places. */
export interface SavedPlace {
  id: string;
  label: string;
  category: PlaceCategoryType;
  city: string;
  area_name: string | null;
  lat: number;
  lon: number;
  typical_start: string | null;
  typical_end: string | null;
  is_default: boolean;
}

/** Create or update payload for Saved Places CRUD. */
export interface SavedPlaceInput {
  id?: string;
  label: string;
  category: PlaceCategoryType;
  city: string;
  area_name?: string | null;
  lat: number;
  lon: number;
  typical_start?: string | null;
  typical_end?: string | null;
  is_default?: boolean;
}

export type VerdictActivityType =
  | 'go_for_run'
  | 'open_windows'
  | 'two_wheeler_commute'
  | 'kids_outdoor_play'
  | 'evening_walk';

export type VerdictLevelType = 'go' | 'modify' | 'skip';

/** Request payload for POST /api/v1/verdict. */
export interface VerdictRequest {
  activity: VerdictActivityType;
  city?: string;
  lat?: number;
  lon?: number;
}

/** Response payload from POST /api/v1/verdict. */
export interface VerdictResponse {
  activity: VerdictActivityType;
  verdict: VerdictLevelType;
  headline: string;
  reason: string;
  best_window: string | null;
  gear_tip: string;
}

/** Single stop in GET /api/v1/account/timeline. */
export interface PlaceTimelineStop {
  place_id: string;
  label: string;
  category: string;
  city: string;
  time_window: string;
  naqi: number;
  naqi_category: string;
  pm2_5: number;
  temp_c: number;
  mask_needed: boolean;
  guidance: string;
}

/** Contextual travel alert when live GPS is >30 km from saved Home. */
export interface TravelAlert {
  away_from_home: boolean;
  home_label: string;
  home_city: string;
  home_naqi: number;
  current_naqi: number;
  distance_km: number;
  summary: string;
}

/** Response payload from GET /api/v1/account/timeline. */
export interface TimelineResponse {
  stops: PlaceTimelineStop[];
  travel_alert: TravelAlert | null;
}

/** Single conversation turn sent in POST /api/v1/assistant/chat history. */
export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

/** Saveable plan card returned by the assistant and stored for Day Plan. */
export interface SavedAssistantPlan {
  id?: string;
  title: string;
  day_scope: 'today' | 'tomorrow';
  time_window: string;
  member_name?: string | null;
  action: string;
  trade_off?: string | null;
  direct_impact: string;
  location_name?: string | null;
  created_at?: string | null;
}

/** Request payload for POST /api/v1/assistant/chat. */
export interface AssistantChatRequest {
  message: string;
  history: ChatTurn[];
  city?: string;
  lat?: number;
  lon?: number;
  day_type?: PlanDayType;
  language: LanguageType;
}

/** Response payload from POST /api/v1/assistant/chat. */
export interface AssistantChatResponse {
  reply: string;
  suggested_plan: SavedAssistantPlan | null;
  follow_up_prompts: string[];
  response_source?: 'llm' | 'fallback' | null;
}

export type MapStationBand =
  | 'Good'
  | 'Satisfactory'
  | 'Moderate'
  | 'Poor'
  | 'Very Poor'
  | 'Severe';

/** Ground air-quality monitoring station returned by GET /api/v1/map/stations. */
export interface MapStation {
  id: number;
  name: string;
  lat: number;
  lon: number;
  pm2_5: number | null;
  pm10: number | null;
  naqi: number;
  category: MapStationBand;
  distance_km: number;
}

/** Gridded Open-Meteo PM2.5 / CPCB NAQI point for whole-area map heatmap. */
export interface MapHeatmapPoint {
  lat: number;
  lon: number;
  pm25: number;
  naqi: number;
  category: MapStationBand;
}

/** Response payload from GET /api/v1/map/stations. */
export interface MapStationsResponse {
  stations: MapStation[];
  heatmap_points?: MapHeatmapPoint[];
  degraded: boolean;
  notice: string | null;
  cached: boolean;
  grid_key: string;
}
