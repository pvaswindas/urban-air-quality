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
  isPast: boolean;
}

export interface WakingHoursSummary {
  slots: WakingHourSlot[];
  trendNote: string;
}

export interface CleanestWindowResolution {
  status: 'active_now' | 'upcoming_today' | 'tomorrow_rollover';
  startTime: string;
  endTime: string;
  startLabel: string;
  endLabel: string;
  rangeLabel: string;
  displayLabel: string;
  remainingMinutes: number | null;
  compactStart: string;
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

export interface DispersionOptions {
  feelsLikeC?: number;
  humidityPct?: number;
  dominantPollutant?: string | null;
}

/**
 * Summarizes wind speed, direction, and climate context into plain-language dispersion.
 */
export function getDispersionMeta(
  windKph: number,
  windDirectionDeg?: number | null,
  options: DispersionOptions = {},
): DispersionMeta {
  const cardinal = getCardinalDirection(windDirectionDeg);
  const feelsLikeC = options.feelsLikeC ?? 20;
  const humidityPct = options.humidityPct ?? 50;
  const isWarm = feelsLikeC >= 26;
  const isPm10 = (options.dominantPollutant ?? '').toLowerCase() === 'pm10';

  const pollutantNoun = isWarm
    ? isPm10
      ? 'road dust'
      : humidityPct >= 70
        ? 'coastal haze'
        : 'humid air'
    : 'winter haze';

  if (windKph < 6) {
    return {
      level: 'Low',
      takeaway: `Too calm to clear ${pollutantNoun}`,
      cardinal,
    };
  }
  if (windKph <= 15) {
    return {
      level: 'Moderate',
      takeaway: `Light breeze clears ${pollutantNoun} slowly`,
      cardinal,
    };
  }
  return {
    level: 'Good',
    takeaway: `Steady breeze sweeps ${pollutantNoun} away`,
    cardinal,
  };
}

function formatRemainingDuration(minutes: number): string {
  if (minutes < 60) {
    return `${minutes}m`;
  }
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins === 0 ? `${hrs}h` : `${hrs}h ${mins}m`;
}

function toHhmm(hour24: number): string {
  const clamped = Math.max(0, Math.min(23, hour24));
  return `${String(clamped).padStart(2, '0')}:00`;
}

function scoreWindowCandidate(
  point: HourlyPm25Point,
  feelsLikeC: number,
): number {
  const naqi = computePm25Naqi(point.pm2_5);
  const wind = point.wind_kph ?? 0;
  const windBonus = wind >= 6 && wind <= 20 ? -8 : 0;
  const comfortPenalty = feelsLikeC > 38 || feelsLikeC < 10 ? 15 : 0;
  return naqi + windBonus + comfortPenalty;
}

/**
 * Resolves the cleanest 5 AM – 9 PM window using a strict 10-minute validity
 * rule and seamless rollover to tomorrow's forecast when today's slots pass.
 */
export function resolveCleanestWindow(
  conditions: ConditionsResponse,
  now: Date = new Date(),
): CleanestWindowResolution {
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const feelsLikeC = conditions.weather.feels_like_c;
  const points = conditions.hourly_window.hourly_pm25_24h;

  const firstDatePrefix =
    points.length > 0 && /^\d{4}-\d{2}-\d{2}/.test(points[0].time)
      ? points[0].time.slice(0, 10)
      : null;

  const todayCandidates: Array<{ hour: number; point: HourlyPm25Point; score: number }> = [];
  const tomorrowCandidates: Array<{ hour: number; point: HourlyPm25Point; score: number }> = [];

  for (const pt of points) {
    const hr = extractHour24(pt.time);
    if (hr === null || hr < 5 || hr > 21) {
      continue;
    }
    const datePrefix = /^\d{4}-\d{2}-\d{2}/.test(pt.time)
      ? pt.time.slice(0, 10)
      : firstDatePrefix;
    const isTomorrowPoint =
      firstDatePrefix !== null &&
      datePrefix !== null &&
      datePrefix !== firstDatePrefix;
    const score = scoreWindowCandidate(pt, feelsLikeC);
    if (isTomorrowPoint) {
      tomorrowCandidates.push({ hour: hr, point: pt, score });
    } else {
      todayCandidates.push({ hour: hr, point: pt, score });
    }
  }

  const pickBestBlock = (
    candidates: Array<{ hour: number; point: HourlyPm25Point; score: number }>,
    minRemainingCheck: boolean,
  ): { startHour: number; endHour: number } | null => {
    const valid = minRemainingCheck
      ? candidates.filter((c) => (c.hour + 1) * 60 - nowMinutes >= 10)
      : candidates;
    if (valid.length === 0) {
      return null;
    }
    let best = valid[0];
    for (const c of valid) {
      if (c.score < best.score) {
        best = c;
      }
    }
    const sorted = [...valid].sort((a, b) => a.hour - b.hour);
    const bestIdx = sorted.findIndex((c) => c.hour === best.hour);
    let startHour = best.hour;
    let endHour = Math.min(21, best.hour + 1);

    if (
      bestIdx + 1 < sorted.length &&
      sorted[bestIdx + 1].hour === best.hour + 1 &&
      sorted[bestIdx + 1].score <= best.score + 15
    ) {
      endHour = Math.min(21, sorted[bestIdx + 1].hour + 1);
    } else if (
      bestIdx - 1 >= 0 &&
      sorted[bestIdx - 1].hour === best.hour - 1 &&
      sorted[bestIdx - 1].score <= best.score + 15
    ) {
      startHour = sorted[bestIdx - 1].hour;
    }
    return { startHour, endHour: Math.max(startHour + 1, endHour) };
  };

  // Also check explicit backend best_outdoor_window if hourly points are sparse
  const todayBlock = pickBestBlock(todayCandidates, true);
  if (todayBlock !== null) {
    const startTime = toHhmm(todayBlock.startHour);
    const endTime = toHhmm(todayBlock.endHour);
    const startLabel = format12HourTime(startTime);
    const endLabel = format12HourTime(endTime);
    const rangeLabel = format12HourRange(startTime, endTime);
    const startMins = todayBlock.startHour * 60;
    const endMins = todayBlock.endHour * 60;

    if (startMins <= nowMinutes && endMins - nowMinutes >= 10) {
      const remainingMinutes = endMins - nowMinutes;
      return {
        status: 'active_now',
        startTime,
        endTime,
        startLabel,
        endLabel,
        rangeLabel,
        displayLabel: `In cleanest window now · ${formatRemainingDuration(remainingMinutes)} left (until ${endLabel})`,
        remainingMinutes,
        compactStart: formatCompactHour(todayBlock.startHour),
      };
    }
    return {
      status: 'upcoming_today',
      startTime,
      endTime,
      startLabel,
      endLabel,
      rangeLabel,
      displayLabel: `Next cleanest time: ${rangeLabel}`,
      remainingMinutes: null,
      compactStart: formatCompactHour(todayBlock.startHour),
    };
  }

  // Fallback check on backend's best_outdoor_window if hourly array had no valid today points
  const backendBest = conditions.hourly_window.best_outdoor_window;
  if (backendBest !== null && todayCandidates.length === 0) {
    const bStart = extractHour24(backendBest.start_time) ?? 15;
    const bEnd = extractHour24(backendBest.end_time) ?? Math.min(21, bStart + 2);
    const endMins = bEnd * 60;
    const startMins = bStart * 60;
    if (endMins - nowMinutes >= 10) {
      const startTime = toHhmm(bStart);
      const endTime = toHhmm(bEnd);
      const startLabel = format12HourTime(startTime);
      const endLabel = format12HourTime(endTime);
      const rangeLabel = format12HourRange(startTime, endTime);
      if (startMins <= nowMinutes) {
        const remainingMinutes = endMins - nowMinutes;
        return {
          status: 'active_now',
          startTime,
          endTime,
          startLabel,
          endLabel,
          rangeLabel,
          displayLabel: `In cleanest window now · ${formatRemainingDuration(remainingMinutes)} left (until ${endLabel})`,
          remainingMinutes,
          compactStart: formatCompactHour(bStart),
        };
      }
      return {
        status: 'upcoming_today',
        startTime,
        endTime,
        startLabel,
        endLabel,
        rangeLabel,
        displayLabel: `Next cleanest time: ${rangeLabel}`,
        remainingMinutes: null,
        compactStart: formatCompactHour(bStart),
      };
    }
  }

  // Roll over to tomorrow
  const tomorrowBlock = pickBestBlock(tomorrowCandidates, false);
  const tStartHour = tomorrowBlock?.startHour ?? 14;
  const tEndHour = tomorrowBlock?.endHour ?? 16;
  const tStartTime = toHhmm(tStartHour);
  const tEndTime = toHhmm(tEndHour);
  const tRange =
    tomorrowBlock !== null
      ? format12HourRange(tStartTime, tEndTime)
      : (conditions.tomorrow_outlook?.best_window ?? '2:00 PM – 4:00 PM');

  return {
    status: 'tomorrow_rollover',
    startTime: tStartTime,
    endTime: tEndTime,
    startLabel: format12HourTime(tStartTime),
    endLabel: format12HourTime(tEndTime),
    rangeLabel: tRange,
    displayLabel: `Next cleanest time: Tomorrow, ${tRange}`,
    remainingMinutes: null,
    compactStart: formatCompactHour(tStartHour),
  };
}

/**
 * Builds the 1-line plain-language personal call placed beneath the NAQI spectrum bar.
 */
export function buildPersonalCall(
  conditions: ConditionsResponse,
  now: Date = new Date(),
): string {
  const naqi = conditions.naqi.index;
  const resolved = resolveCleanestWindow(conditions, now);

  if (naqi > 300) {
    return `Avoid outdoor exertion today. ${resolved.displayLabel}.`;
  }
  if (naqi > 200) {
    return `Skip heavy outdoor routines. ${resolved.displayLabel}.`;
  }
  if (naqi > 100) {
    return `Go easy outdoors right now. ${resolved.displayLabel}.`;
  }
  return resolved.status === 'active_now'
    ? `Air is comfortable outdoors. ${resolved.displayLabel}.`
    : `Air is comfortable for walks and errands. ${resolved.displayLabel}.`;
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
  now: Date = new Date(),
): NextUpBriefing {
  const naqi = conditions.naqi.index;
  const resolved = resolveCleanestWindow(conditions, now);
  const bestCompact =
    resolved.status === 'tomorrow_rollover'
      ? `Tomorrow ${resolved.compactStart}`
      : resolved.compactStart;
  const bestRange =
    resolved.status === 'tomorrow_rollover'
      ? `Tomorrow, ${resolved.rangeLabel}`
      : resolved.rangeLabel;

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
  const currentHour = now.getHours();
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
        : bestRange;

  let statusLabel =
    resolved.status === 'active_now' ? 'Cleanest Window Now' : 'Safe';
  let statusClass = 'status-badge-good';
  if (naqi > 200) {
    statusLabel =
      resolved.status !== 'active_now' && (nextUserRoutine?.outdoor ?? true)
        ? `Shift to ${bestCompact}`
        : 'Wear N95';
    statusClass = 'status-badge-verypoor';
  } else if (naqi > 100) {
    if (resolved.status === 'active_now') {
      statusLabel = 'Best Air Now';
      statusClass = 'status-badge-moderate';
    } else if (nextUserRoutine?.outdoor ?? true) {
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
      conditions.weather.feels_like_c <= 16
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
  const hasKids = (setup?.members ?? []).some(
    (m) => m.age_group === 'child' || m.age_group === 'infant',
  );
  const hasSeniors = (setup?.members ?? []).some((m) => m.age_group === 'senior');
  const hasAsthma = (setup?.members ?? []).some((m) =>
    m.conditions.includes('asthma') || m.conditions.includes('copd'),
  );
  const needsN95Chip =
    naqi >= 201 ||
    (naqi >= 151 && (hasAsthma || hasSeniors || hasKids)) ||
    conditions.safety.mask_tier === 'n95_mandatory';

  const chips: PrecautionChip[] = [];
  if (needsN95Chip) {
    chips.push({
      id: 'n95_mask',
      label: 'N95 Mask',
      detail: 'Fitted seal outdoors',
    });
  }
  chips.push({
    id: 'windows',
    label: naqi > 100 ? 'Shut Windows' : 'Air Out 20m',
    detail: naqi > 100 ? 'Block outdoor haze' : bestRange,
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
  if (conditions.weather.feels_like_c <= 16) {
    chips.push({
      id: 'warm_layer',
      label: 'Warm Layer',
      detail: 'Protect airways from chill',
    });
  } else if (conditions.weather.feels_like_c >= 30) {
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

  const futureWalkPrompt =
    currentHour < 18
      ? `Walk at ${formatCompactHour(Math.max(currentHour + 1, 17))}?`
      : 'Best time tomorrow?';

  const quickAsks: string[] = [
    nextUserRoutine !== null
      ? `Best time for ${nextUserRoutine.name.toLowerCase()}?`
      : futureWalkPrompt,
    'Air out rooms?',
    hasKids
      ? 'Safe for kids?'
      : hasSeniors
        ? 'Safe for parents?'
        : naqi > 100
          ? "What's causing dust?"
          : 'Safe to step out now?',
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
 * Builds the 5 AM – 9 PM daytime hourly air strip (2-hour cadence), calibrated
 * to the live sensor NAQI at `Now` and smoothed across the next 2 slots.
 */
export function buildWakingHoursSummary(
  conditions: ConditionsResponse,
  now: Date = new Date(),
): WakingHoursSummary {
  const points = conditions.hourly_window.hourly_pm25_24h;
  const mappedPoints: Array<{ hour24: number; point: HourlyPm25Point }> = [];

  for (const pt of points) {
    const hr = extractHour24(pt.time);
    if (hr !== null && hr >= 5 && hr <= 21) {
      mappedPoints.push({ hour24: hr, point: pt });
    }
  }

  const resolved = resolveCleanestWindow(conditions, now);
  const bestHour =
    resolved.status === 'tomorrow_rollover'
      ? null
      : extractHour24(resolved.startTime);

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
      isPast: false,
    });
  }

  let nowIdx = 0;
  if (slots.length > 0) {
    const currentHour = now.getHours();
    let smallestNowDiff = Infinity;
    for (let i = 0; i < slots.length; i += 1) {
      const diff = Math.abs(slots[i].hour24 - currentHour);
      if (diff < smallestNowDiff) {
        smallestNowDiff = diff;
        nowIdx = i;
      }
    }
    slots[nowIdx].isNow = true;

    // Live sensor calibration at Now, decaying over +1 and +2 slots.
    const liveNaqi = conditions.naqi.index;
    const rawNowNaqi = slots[nowIdx].naqi;
    const offset = liveNaqi - rawNowNaqi;
    const weights: Array<[number, number]> = [
      [0, 1.0],
      [1, 0.65],
      [2, 0.3],
    ];
    for (const [delta, weight] of weights) {
      const idx = nowIdx + delta;
      if (idx >= 0 && idx < slots.length) {
        const calibrated = Math.min(
          500,
          Math.max(0, Math.round(slots[idx].naqi + offset * weight)),
        );
        slots[idx].naqi = calibrated;
        slots[idx].band = getCpcbBandMeta(calibrated);
      }
    }

    for (let i = 0; i < slots.length; i += 1) {
      if (i < nowIdx && slots[i].hour24 < currentHour) {
        slots[i].isPast = true;
      }
    }

    if (bestHour !== null) {
      let bestIdx = 0;
      let smallestBestDiff = Infinity;
      for (let i = 0; i < slots.length; i += 1) {
        if (slots[i].isPast) {
          continue;
        }
        const diff = Math.abs(slots[i].hour24 - bestHour);
        if (diff < smallestBestDiff) {
          smallestBestDiff = diff;
          bestIdx = i;
        }
      }
      slots[bestIdx].isBest = true;
    }
  }

  const upcomingSlots = slots.slice(nowIdx, nowIdx + 4);
  const steadyGood =
    upcomingSlots.length >= 2 && upcomingSlots.every((s) => s.naqi <= 100);

  const worst = conditions.hourly_window.worst_smog_window;
  const worstLabel =
    worst !== null ? format12HourRange(worst.start_time, worst.end_time) : null;

  let trendNote: string;
  if (steadyGood) {
    trendNote = 'Steady comfortable air expected over the next few hours.';
  } else if (resolved.status === 'tomorrow_rollover') {
    trendNote = `${resolved.displayLabel}. Evening air stays elevated tonight.`;
  } else if (worstLabel !== null) {
    trendNote = `Heavier haze builds around ${worstLabel}. ${resolved.displayLabel}.`;
  } else {
    trendNote = `${resolved.displayLabel}.`;
  }

  return { slots, trendNote };
}
