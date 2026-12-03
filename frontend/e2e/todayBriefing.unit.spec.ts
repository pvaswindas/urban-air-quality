import { expect, test } from '@playwright/test';
import {
  buildNextUpBriefing,
  buildWakingHoursSummary,
  getDispersionMeta,
  resolveCleanestWindow,
} from '../src/lib/todayBriefing';
import type { ConditionsResponse, PlanResponse, UserSetup } from '../src/types/conditions';
import type { UserProfile } from '../src/types/profile';

function makeConditions(overrides: Partial<ConditionsResponse> = {}): ConditionsResponse {
  return {
    location: {
      name: 'Kozhikode',
      area_name: 'Kozhikode',
      lat: 11.2588,
      lon: 75.7804,
      sensor_name: 'Open-Meteo',
      sensor_distance_km: 1.2,
      last_updated: '2026-12-02T14:00:00Z',
    },
    naqi: {
      index: 82,
      category: 'Satisfactory',
      dominant_pollutant: 'pm10',
      sub_indices: { pm2_5: 82, pm10: 95 },
    },
    pollutants: {
      pm2_5: 48,
      pm10: 95,
      no2: 18,
      so2: 5,
      o3: 32,
    },
    weather: {
      temp_c: 29,
      feels_like_c: 31,
      humidity_pct: 76,
      wind_kph: 4,
      wind_direction_deg: 270,
      condition: 'Partly Cloudy',
      uv_index: 5,
    },
    safety: {
      mask_tier: 'none',
      cold_alert: 'none',
      ventilation_window: '15:00 to 17:00',
      co_heating_warning: false,
      who_pm25_excess_ratio: 3.2,
      who_pm25_limit: 15,
    },
    hourly_window: {
      best_outdoor_window: {
        start_time: '15:00',
        end_time: '17:00',
        avg_pm25: 32,
      },
      worst_smog_window: {
        start_time: '07:00',
        end_time: '09:00',
        avg_pm25: 62,
      },
      ventilation_window_slot: {
        start_time: '15:00',
        end_time: '17:00',
        avg_pm25: 32,
      },
      hourly_pm25_24h: [
        { time: '2026-12-02T07:00', pm2_5: 62, wind_kph: 4 },
        { time: '2026-12-02T09:00', pm2_5: 55, wind_kph: 6 },
        { time: '2026-12-02T11:00', pm2_5: 48, wind_kph: 8 },
        { time: '2026-12-02T13:00', pm2_5: 42, wind_kph: 10 },
        { time: '2026-12-02T15:00', pm2_5: 30, wind_kph: 12 },
        { time: '2026-12-02T17:00', pm2_5: 36, wind_kph: 9 },
        { time: '2026-12-02T19:00', pm2_5: 50, wind_kph: 5 },
        { time: '2026-12-02T21:00', pm2_5: 58, wind_kph: 4 },
        { time: '2026-12-03T07:00', pm2_5: 52, wind_kph: 5 },
        { time: '2026-12-03T14:00', pm2_5: 25, wind_kph: 11 },
      ],
    },
    tomorrow_outlook: {
      best_window: '2:00 PM – 4:00 PM',
      peak_time: '7:00 AM',
      peak_naqi: 120,
      summary: 'Tomorrow afternoon looks cleaner.',
    },
    is_fallback: false,
    ...overrides,
  };
}

const dummyPlan: PlanResponse = {
  conditions: makeConditions(),
  summary: 'Summary',
  routine_blocks: [],
  indoor_actions: [],
  myth_busters: [],
  emergency_triggers: [],
  member_alerts: [],
  proactive_insights: [],
  day_type: 'weekday',
  model_used: 'rule-fallback',
  is_ai_fallback: true,
  disclaimer: 'Not medical advice.',
};

const baseProfile: UserProfile = {
  displayName: '',
  homeCity: 'Kozhikode',
  homeLat: 11.2588,
  homeLon: 75.7804,
  persona: 'general',
  indoorHeating: 'none',
  hasAirPurifier: false,
  language: 'en',
  customRoutines: [],
};

test.describe('todayBriefing Pass A unit tests', () => {
  test('10-minute window rule: Active Now, <10m jump, and Tomorrow rollover', () => {
    const conditions = makeConditions();

    // 3:20 PM -> inside 3:00 PM – 4:00 PM (with adjacent 4 PM -> 3-5 PM) -> active_now
    const activeNow = resolveCleanestWindow(conditions, new Date(2026, 11, 2, 15, 20));
    expect(activeNow.status).toBe('active_now');
    expect(activeNow.displayLabel).toContain('In cleanest window now');
    expect(activeNow.displayLabel).toContain('left');

    // 11:00 AM -> 3:00 PM is upcoming today
    const upcoming = resolveCleanestWindow(conditions, new Date(2026, 11, 2, 11, 0));
    expect(upcoming.status).toBe('upcoming_today');
    expect(upcoming.displayLabel).toContain('Next cleanest time:');

    // 9:52 PM (only 8 mins left in 9 PM slot) -> rolls over to Tomorrow
    const rollover = resolveCleanestWindow(conditions, new Date(2026, 11, 2, 21, 52));
    expect(rollover.status).toBe('tomorrow_rollover');
    expect(rollover.displayLabel).toContain('Tomorrow,');
  });

  test('Live sensor calibration anchors Now slot and suppresses steady-good smog warning', () => {
    const conditions = makeConditions({
      naqi: {
        index: 90,
        category: 'Satisfactory',
        dominant_pollutant: 'pm2_5',
        sub_indices: { pm2_5: 90 },
      },
    });
    const summary = buildWakingHoursSummary(conditions, new Date(2026, 11, 2, 15, 10));
    const nowSlot = summary.slots.find((s) => s.isNow);
    expect(nowSlot?.naqi).toBe(90);
    expect(summary.trendNote).not.toContain('Smog tends to build');
    expect(summary.trendNote).toContain('Steady comfortable air');
  });

  test('Climate-aware dispersion copy avoids winter haze when feels_like >= 26C', () => {
    const warmCoastal = getDispersionMeta(4, 270, {
      feelsLikeC: 31,
      humidityPct: 78,
      dominantPollutant: 'pm2_5',
    });
    expect(warmCoastal.takeaway.toLowerCase()).not.toContain('winter haze');
    expect(warmCoastal.takeaway.toLowerCase()).toContain('coastal haze');

    const warmDust = getDispersionMeta(4, 270, {
      feelsLikeC: 31,
      humidityPct: 45,
      dominantPollutant: 'pm10',
    });
    expect(warmDust.takeaway.toLowerCase()).toContain('road dust');
  });

  test('Household-gated precaution chips & time-aware quick-ask chips', () => {
    const conditions = makeConditions({
      naqi: {
        index: 135,
        category: 'Moderate',
        dominant_pollutant: 'pm10',
        sub_indices: { pm2_5: 135 },
      },
    });
    // General user without purifier at 7 PM -> no N95 Mask, no Purifier, no Warm Layer, no past Walk at 6 PM
    const generalEvening = buildNextUpBriefing(
      conditions,
      dummyPlan,
      null,
      baseProfile,
      new Date(2026, 11, 2, 19, 10),
    );
    expect(generalEvening.chips.some((c) => c.id === 'n95_mask')).toBe(false);
    expect(generalEvening.chips.some((c) => c.id === 'purifier')).toBe(false);
    expect(generalEvening.chips.some((c) => c.id === 'warm_layer')).toBe(false);
    expect(generalEvening.chips.some((c) => c.id === 'water_bottle')).toBe(true);
    expect(generalEvening.quickAsks).not.toContain('Walk at 6 PM?');

    // Household with purifier + Asthma at NAQI 165 -> N95 Mask & Purifier shown
    const sensitiveSetup: UserSetup = {
      display_name: 'Meera',
      language: 'en',
      members: [
        {
          id: 'm1',
          name: 'Meera',
          relationship: 'self',
          age_group: 'adult',
          conditions: ['asthma'],
          daily_role: 'office_commuter',
          commute_mode: 'none',
          open_to_public_transit: false,
          routines: [],
        },
      ],
      home_gear: {
        indoor_devices: ['hepa_purifier'],
        personal_gear: [],
        heating_cooking: [],
        custom_items: [],
      },
      lifestyle: {
        living_setup: 'alone',
        pets: [],
        work_mode: 'office',
        commute_mode: 'none',
        wake_time: '06:30',
        sleep_time: '22:30',
        activities: [],
      },
      saved_places: [],
    };
    const sensitiveConditions = makeConditions({
      naqi: {
        index: 165,
        category: 'Moderate',
        dominant_pollutant: 'pm2_5',
        sub_indices: { pm2_5: 165 },
      },
    });
    const sensitiveBriefing = buildNextUpBriefing(
      sensitiveConditions,
      dummyPlan,
      sensitiveSetup,
      baseProfile,
      new Date(2026, 11, 2, 11, 0),
    );
    expect(sensitiveBriefing.chips.some((c) => c.id === 'n95_mask')).toBe(true);
    expect(sensitiveBriefing.chips.some((c) => c.id === 'purifier')).toBe(true);
  });
});
