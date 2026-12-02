import { format12HourRange, format12HourTime } from './time';
import type {
  ConditionsResponse,
  HourlyPm25Point,
  PlanResponse,
  UserSetup,
} from '../types/conditions';
import type { UserProfile } from '../types/profile';

export type CpcbBandLabel =
  | 'Good'
  | 'Satisfactory'
  | 'Moderate'
  | 'Poor'
  | 'Very Poor'
  | 'Severe';

export interface CpcbBandMeta {
  label: CpcbBandLabel;
  badgeClass: string;
  dotClass: string;
  barColor: string;
}

export interface HouseholdContextPill {
  label: string;
  isDefault: boolean;
}

export interface PrecautionChip {
  id: string;
  label: string;
  detail: string;
}

export interface NextUpBriefing {
  headerLabel: string;
  statusLabel: string;
  statusClass: string;
  headline: string;
  timeLabel: string;
  fallbackLine: string;
  chips: PrecautionChip[];
  quickAsks: string[];
}

export interface WakingHourSlot {
  hour24: number;
  timeLabel: string;
  naqi: number;
  band: CpcbBandMeta;
  windKph: number | null;
  isNow: boolean;
  isBest: boolean;
}

export interface WakingHoursSummary {
  slots: WakingHourSlot[];
  trendNote: string;
}

export interface DispersionMeta {
  level: 'Low' | 'Moderate' | 'Good';
  takeaway: string;
  cardinal: string | null;
}

const PM25_BREAKPOINTS: ReadonlyArray<[number, number, number, number]> = [
  [0, 30, 0, 50],
  [30, 60, 51, 100],
  [60, 90, 101, 200],
  [90, 120, 201, 300],
  [120, 250, 301, 400],
  [250, 380, 401, 500],
];

const WAKING_SLOT_HOURS: ReadonlyArray<number> = [
  5, 7, 9, 11, 13, 15, 17, 19, 21,
];

const CONDITION_LABELS: Record<string, string> = {
  asthma: 'Asthma',
  copd: 'COPD',
  allergies_sinusitis: 'Allergies',
  heart_condition: 'Heart care',
  pregnancy: 'Pregnancy',
  migraines: 'Migraines',
  sensitive_eyes: 'Sensitive eyes',
};

/**
 * Computes CPCB PM2.5 sub-index using the exact piecewise breakpoints from backend/app/services/naqi.py.
 */
export function computePm25Naqi(pm25: number): number {
  const value = Math.max(0, pm25);
  for (let i = 0; i < PM25_BREAKPOINTS.length; i += 1) {
    const [cLow, cHigh, iLow, iHigh] = PM25_BREAKPOINTS[i];
    const isFirst = i === 0;
    if ((isFirst && value <= cHigh) || (value > cLow && value <= cHigh)) {
      const ratio = (value - cLow) / (cHigh - cLow);
      return Math.min(500, Math.max(0, Math.round(iLow + ratio * (iHigh - iLow))));
    }
  }
  const [cLow, cHigh, iLow, iHigh] = PM25_BREAKPOINTS[PM25_BREAKPOINTS.length - 1];
  const ratio = (value - cLow) / (cHigh - cLow);
  return Math.min(500, Math.max(0, Math.round(iLow + ratio * (iHigh - iLow))));
}

/**
 * Maps a numeric CPCB NAQI score (0–500) to official CPCB band metadata and theme-safe classes.
 */
export function getCpcbBandMeta(naqiIndex: number): CpcbBandMeta {
  if (naqiIndex <= 50) {
    return {
      label: 'Good',
      badgeClass: 'status-badge-good',
      dotClass: 'bg-emerald-500',
      barColor: '#10b981',
    };
  }
  if (naqiIndex <= 100) {
    return {
      label: 'Satisfactory',
      badgeClass: 'status-badge-satisfactory',
      dotClass: 'bg-lime-500',
      barColor: '#84cc16',
    };
  }
  if (naqiIndex <= 200) {
    return {
      label: 'Moderate',
      badgeClass: 'status-badge-moderate',
      dotClass: 'bg-amber-500',
      barColor: '#f59e0b',
    };
  }
  if (naqiIndex <= 300) {
    return {
      label: 'Poor',
      badgeClass: 'status-badge-poor',
      dotClass: 'bg-orange-500',
      barColor: '#f97316',
    };
  }
  if (naqiIndex <= 400) {
    return {
      label: 'Very Poor',
      badgeClass: 'status-badge-verypoor',
      dotClass: 'bg-rose-500',
      barColor: '#f43f5e',
    };
  }
  return {
    label: 'Severe',
    badgeClass: 'status-badge-severe',
    dotClass: 'bg-red-600',
    barColor: '#dc2626',
  };
}

/**
 * Extracts local 24-hour clock hour (0–23) from an ISO or HH:MM timestamp.
 */
export function extractHour24(rawTime: string): number | null {
  const match = /(?:T|^)(\d{2}):(\d{2})/.exec(rawTime.trim());
  if (match === null) {
    return null;
  }
  const hr = Number(match[1]);
  return Number.isNaN(hr) || hr < 0 || hr > 23 ? null : hr;
}

/**
 * Formats an integer 24-hour clock hour into compact display time (e.g. `3 PM`).
 */
export function formatCompactHour(hour24: number): string {
  const period = hour24 >= 12 ? 'PM' : 'AM';
  const h12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${h12} ${period}`;
}

/**
 * Builds the subtle clickable household context pill above the hero NAQI reading.
 */
export function buildHouseholdContextPill(
  setup: UserSetup | null,
  profile: UserProfile,
): HouseholdContextPill {
  const tags: string[] = [];
  const members = setup?.members ?? [];

  for (const m of members) {
    for (const c of m.conditions) {
      if (c !== 'none') {
        const mapped = CONDITION_LABELS[c];
        if (mapped && !tags.includes(mapped)) {
          tags.push(mapped);
        }
      }
    }
  }

  if (
    members.some((m) => m.age_group === 'child' || m.age_group === 'infant') &&
    tags.length < 2
  ) {
    tags.push('Kids');
  }
  if (members.some((m) => m.age_group === 'senior') && tags.length < 2) {
    tags.push('Seniors');
  }

  const hasPurifier =
    profile.hasAirPurifier ||
    Boolean(setup?.home_gear.indoor_devices.includes('hepa_purifier'));
  if (hasPurifier && tags.length < 2) {
    tags.push('HEPA Purifier');
  }

  const hasN95 = Boolean(setup?.home_gear.personal_gear.includes('n95_ffp2_mask'));
  if (hasN95 && tags.length < 2) {
    tags.push('N95 Mask');
  }

  if (tags.length > 0) {
    return {
      label: `For your home · ${tags.slice(0, 2).join(', ')}`,
      isDefault: false,
    };
  }

  if (setup !== null && setup.lifestyle.living_setup !== 'alone') {
    return {
      label: 'For your home · Household tuned',
      isDefault: false,
    };
  }

  return {
    label: 'General profile · Tune in Household',
    isDefault: true,
  };
}

/**
 * Converts wind azimuth in degrees into an 8-point cardinal compass label.
 */
export function getCardinalDirection(deg: number | null | undefined): string | null {
  if (deg === null || deg === undefined || Number.isNaN(deg)) {
    return null;
  }
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
  const normalized = ((deg % 360) + 360) % 360;
  return dirs[Math.round(normalized / 45) % 8];
}

/**
 * Summarizes wind speed and direction into plain-language atmospheric dispersion.
 */
export function getDispersionMeta(
  windKph: number,
  windDirectionDeg?: number | null,
): DispersionMeta {
  const cardinal = getCardinalDirection(windDirectionDeg);
  if (windKph < 6) {
    return {
      level: 'Low',
      takeaway: 'Too calm to clear winter haze',
      cardinal,
    };
  }
  if (windKph <= 15) {
    return {
      level: 'Moderate',
      takeaway: 'Light breeze clears surface haze slowly',
      cardinal,
    };
  }
  return {
    level: 'Good',
    takeaway: 'Steady breeze sweeps trapped smoke away',
    cardinal,
  };
}

/**
 * Builds the 1-line plain-language personal call placed beneath the NAQI spectrum bar.
 */
export function buildPersonalCall(conditions: ConditionsResponse): string {
  const naqi = conditions.naqi.index;
  const best = conditions.hourly_window.best_outdoor_window;
  const bestLabel =
    best !== null ? format12HourRange(best.start_time, best.end_time) : null;

  if (naqi > 300) {
    return bestLabel !== null
      ? `Avoid outdoor exertion today. Briefest low-haze slot is ${bestLabel}.`
      : 'Avoid outdoor exertion today and keep indoor air filtered.';
  }
  if (naqi > 200) {
    return bestLabel !== null
      ? `Skip heavy outdoor routines. Best air window is ${bestLabel}.`
      : 'Keep outdoor trips short and wear a well-fitted N95 mask.';
  }
  if (naqi > 100) {
    return bestLabel !== null
      ? `Go easy outdoors right now. Best air is ${bestLabel}.`
      : 'Moderate dust outside — shorten brisk workouts and watch symptoms.';
  }
  return bestLabel !== null
    ? `Air is comfortable outdoors. Cleanest window is ${bestLabel}.`
    : 'Air is comfortable for walks, commutes, and airing out rooms.';
}

/**
 * Builds the right-hand "Next Up & Precautions" briefing from user routines,
 * live NAQI, household gear, and contextual assistant prompts.
 */
export function buildNextUpBriefing(
  conditions: ConditionsResponse,
  plan: PlanResponse,
  setup: UserSetup | null,
  profile: UserProfile,
): NextUpBriefing {
  const naqi = conditions.naqi.index;
  const best = conditions.hourly_window.best_outdoor_window;
  const bestCompact =
    best !== null ? formatCompactHour(extractHour24(best.start_time) ?? 15) : null;
  const bestRange =
    best !== null ? format12HourRange(best.start_time, best.end_time) : null;

  const userActivities = [
    ...((setup?.lifestyle.activities.length ?? 0) > 0
      ? (setup?.lifestyle.activities ?? [])
      : (profile.customRoutines ?? [])
    ).map((a) => ({
      name: a.name,
      preferred_time: a.preferred_time,
      outdoor: a.outdoor,
      memberName: a.member_name ?? null,
    })),
    ...(setup?.members ?? []).flatMap((m) =>
      (m.routines ?? []).map((r) => ({
        name: r.name,
        preferred_time: r.preferred_time,
        outdoor: r.outdoor,
        memberName: m.name,
      })),
    ),
  ];

  const wakingUserRoutines = userActivities
    .map((item) => ({
      ...item,
      hour: extractHour24(item.preferred_time),
    }))
    .filter(
      (item): item is typeof item & { hour: number } =>
        item.hour !== null && item.hour >= 5 && item.hour <= 21,
    )
    .sort((a, b) => a.preferred_time.localeCompare(b.preferred_time));

  const hasSavedRoutines = wakingUserRoutines.length > 0;
  const currentHour = new Date().getHours();
  const nextUserRoutine =
    wakingUserRoutines.find((r) => r.hour >= currentHour) ??
    wakingUserRoutines[0] ??
    null;

  const firstPlanBlock = plan.routine_blocks[0] ?? null;

  const headerLabel = hasSavedRoutines
    ? 'NEXT UP & PRECAUTIONS'
    : 'BEFORE YOU STEP OUT';

  const headline =
    nextUserRoutine !== null
      ? nextUserRoutine.memberName !== null &&
        nextUserRoutine.memberName.trim() !== ''
        ? `${nextUserRoutine.name} (${nextUserRoutine.memberName})`
        : nextUserRoutine.name
      : firstPlanBlock !== null
        ? firstPlanBlock.activity
        : 'Outdoor errands & daily commute';

  const timeLabel =
    nextUserRoutine !== null
      ? format12HourTime(nextUserRoutine.preferred_time)
      : firstPlanBlock !== null
        ? firstPlanBlock.time_label
        : (bestRange ?? 'Today');

  let statusLabel = 'Safe';
  let statusClass = 'status-badge-good';
  if (naqi > 200) {
    statusLabel =
      bestCompact !== null && (nextUserRoutine?.outdoor ?? true)
        ? `Shift to ${bestCompact}`
        : 'Wear N95';
    statusClass = 'status-badge-verypoor';
  } else if (naqi > 100) {
    if (bestCompact !== null && (nextUserRoutine?.outdoor ?? true)) {
      statusLabel = `Shift to ${bestCompact}`;
      statusClass = 'status-badge-moderate';
    } else {
      statusLabel = 'Wear N95';
      statusClass = 'status-badge-moderate';
    }
  } else if (conditions.safety.mask_tier !== 'none') {
    statusLabel = 'Wear N95';
    statusClass = 'status-badge-satisfactory';
  }

  let fallbackLine: string;
  if (naqi > 200) {
    fallbackLine =
      'If you still go: wear a sealed N95/FFP2 mask, avoid main roads, and shorten the trip.';
  } else if (naqi > 100) {
    fallbackLine =
      conditions.weather.feels_like_c <= 15
        ? 'If you still go: keep effort gentle, layer up against chill, and carry an N95.'
        : 'If you still go: keep breathing steady, pick quieter lanes, and watch for irritation.';
  } else if (conditions.weather.feels_like_c <= 13.8) {
    fallbackLine =
      'If you step out early: layer warmly over your chest and neck to ease cold-air strain.';
  } else {
    fallbackLine =
      'Conditions look steady right now — stay hydrated and enjoy your planned window.';
  }

  const hasPurifier =
    profile.hasAirPurifier ||
    Boolean(setup?.home_gear.indoor_devices.includes('hepa_purifier'));

  const chips: PrecautionChip[] = [];
  if (naqi > 100 || conditions.safety.mask_tier !== 'none') {
    chips.push({
      id: 'n95_mask',
      label: 'N95 Mask',
      detail: 'Fitted seal outdoors',
    });
  }
  chips.push({
    id: 'windows',
    label: naqi > 100 ? 'Shut Windows' : 'Air Out 20m',
    detail:
      naqi > 100
        ? 'Block outdoor haze'
        : (bestRange ?? 'Brief cross-ventilation'),
  });
  if (hasPurifier) {
    chips.push({
      id: 'purifier',
      label: naqi > 150 ? 'Purifier High' : 'Purifier Auto',
      detail: 'Keep room doors closed',
    });
  } else if (naqi > 150) {
    chips.push({
      id: 'exhaust',
      label: 'Kitchen Exhaust',
      detail: 'Run while cooking',
    });
  }
  if (conditions.weather.feels_like_c <= 15) {
    chips.push({
      id: 'warm_layer',
      label: 'Warm Layer',
      detail: 'Protect airways from chill',
    });
  }
  if (chips.length < 3 && conditions.weather.feels_like_c >= 26) {
    chips.push({
      id: 'water_bottle',
      label: 'Water Bottle',
      detail: 'Stay hydrated',
    });
  }
  if (chips.length === 1) {
    chips.push({
      id: 'check_wind',
      label: 'Light Pace',
      detail: 'Easy outdoor breathing',
    });
  }

  const hasKids = (setup?.members ?? []).some(
    (m) => m.age_group === 'child' || m.age_group === 'infant',
  );
  const hasSeniors = (setup?.members ?? []).some((m) => m.age_group === 'senior');

  const quickAsks: string[] = [
    nextUserRoutine !== null
      ? `Best time for ${nextUserRoutine.name.toLowerCase()}?`
      : 'Walk at 6 PM?',
    'Air out rooms?',
    hasKids
      ? 'Safe for kids?'
      : hasSeniors
        ? 'Safe for parents?'
        : 'Should I skip my run?',
  ];

  return {
    headerLabel,
    statusLabel,
    statusClass,
    headline,
    timeLabel,
    fallbackLine,
    chips: chips.slice(0, 4),
    quickAsks,
  };
}

/**
 * Builds the 5 AM – 9 PM waking-hours slot row (2-hour cadence) and trend summary.
 */
export function buildWakingHoursSummary(
  conditions: ConditionsResponse,
): WakingHoursSummary {
  const points = conditions.hourly_window.hourly_pm25_24h;
  const mappedPoints: Array<{ hour24: number; point: HourlyPm25Point }> = [];

  for (const pt of points) {
    const hr = extractHour24(pt.time);
    if (hr !== null && hr >= 5 && hr <= 21) {
      mappedPoints.push({ hour24: hr, point: pt });
    }
  }

  const bestHour =
    conditions.hourly_window.best_outdoor_window !== null
      ? extractHour24(conditions.hourly_window.best_outdoor_window.start_time)
      : null;

  const slots: WakingHourSlot[] = [];
  for (const targetHour of WAKING_SLOT_HOURS) {
    const exact = mappedPoints.find((item) => item.hour24 === targetHour);
    const nearby =
      exact ??
      mappedPoints.find((item) => Math.abs(item.hour24 - targetHour) === 1);
    if (nearby === undefined) {
      continue;
    }
    const naqi = computePm25Naqi(nearby.point.pm2_5);
    slots.push({
      hour24: targetHour,
      timeLabel: formatCompactHour(targetHour),
      naqi,
      band: getCpcbBandMeta(naqi),
      windKph:
        nearby.point.wind_kph !== undefined && nearby.point.wind_kph !== null
          ? Math.round(nearby.point.wind_kph)
          : null,
      isNow: false,
      isBest: false,
    });
  }

  if (slots.length > 0) {
    const currentHour = new Date().getHours();
    let nowIdx = 0;
    let smallestNowDiff = Infinity;
    for (let i = 0; i < slots.length; i += 1) {
      const diff = Math.abs(slots[i].hour24 - currentHour);
      if (diff < smallestNowDiff) {
        smallestNowDiff = diff;
        nowIdx = i;
      }
    }
    slots[nowIdx].isNow = true;

    let bestIdx = 0;
    if (bestHour !== null) {
      let smallestBestDiff = Infinity;
      for (let i = 0; i < slots.length; i += 1) {
        const diff = Math.abs(slots[i].hour24 - bestHour);
        if (diff < smallestBestDiff) {
          smallestBestDiff = diff;
          bestIdx = i;
        }
      }
    } else {
      let lowestNaqi = Infinity;
      for (let i = 0; i < slots.length; i += 1) {
        if (slots[i].naqi < lowestNaqi) {
          lowestNaqi = slots[i].naqi;
          bestIdx = i;
        }
      }
    }
    slots[bestIdx].isBest = true;
  }

  const worst = conditions.hourly_window.worst_smog_window;
  const best = conditions.hourly_window.best_outdoor_window;
  const worstLabel =
    worst !== null ? format12HourRange(worst.start_time, worst.end_time) : null;
  const bestLabel =
    best !== null ? format12HourRange(best.start_time, best.end_time) : null;

  let trendNote =
    'Hourly waking-hour forecast highlights when outdoor air clears.';
  if (worstLabel !== null && bestLabel !== null) {
    trendNote = `Smog tends to build around ${worstLabel}, while the cleanest window opens around ${bestLabel}.`;
  } else if (bestLabel !== null) {
    trendNote = `Cleanest waking-hour breeze arrives around ${bestLabel}.`;
  }

  return { slots, trendNote };
}
