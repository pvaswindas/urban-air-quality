/** Geographic metadata resolved for a city or coordinate pair. */
export interface LocationInfo {
  name: string;
  lat: number;
  lon: number;
  country: string;
  admin1: string | null;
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
  is_cold_wave: boolean;
  weather_code: number | null;
}

/** Single hourly PM2.5 and temperature forecast point. */
export interface HourlyPm25Point {
  time: string;
  pm2_5: number;
  temp_c: number | null;
}

/** Two-hour outdoor activity window summary. */
export interface TimeWindow {
  start_time: string;
  end_time: string;
  avg_pm25: number;
  avg_temp_c: number | null;
}

/** 24-hour PM2.5 trend and optimal/worst outdoor windows. */
export interface HourlyWindow {
  best_outdoor_window: TimeWindow | null;
  worst_smog_window: TimeWindow | null;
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

/** Request payload for POST /api/v1/plan. */
export interface PlanRequest {
  city?: string;
  lat?: number;
  lon?: number;
  persona: PersonaType;
  activities: string[];
  indoor_heating: IndoorHeatingType;
  has_air_purifier: boolean;
  language: LanguageType;
}

/** Single time-slotted daily routine recommendation. */
export interface RoutineBlock {
  time_label: string;
  activity: string;
  risk_level: RiskLevelType;
  action: string;
  mask_required: boolean;
}

/** Complete response payload from POST /api/v1/plan. */
export interface PlanResponse {
  conditions: ConditionsResponse;
  summary: string;
  routine_blocks: RoutineBlock[];
  indoor_actions: string[];
  myth_busters: string[];
  emergency_triggers: string[];
  model_used: string;
  is_ai_fallback: boolean;
  disclaimer: string;
}
