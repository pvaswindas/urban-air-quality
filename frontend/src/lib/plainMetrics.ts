import type { ConditionsResponse, UserSetup } from '../types/conditions';

export type CarryIconKey =
  | 'mask'
  | 'glasses'
  | 'umbrella'
  | 'jacket'
  | 'shirt'
  | 'bottle'
  | 'check';

export interface CarryChecklistItem {
  id: string;
  label: string;
  icon: CarryIconKey;
}

function isRainWeatherCode(code: number | null): boolean {
  if (code === null) {
    return false;
  }
  return (
    (code >= 51 && code <= 67) ||
    (code >= 80 && code <= 82) ||
    (code >= 95 && code <= 99)
  );
}

/**
 * Builds a deterministic, zero-token "Before you step out" carry checklist
 * from live NAQI, weather conditions, and saved household setup.
 */
export function buildCarryChecklist(
  conditions: ConditionsResponse,
  setup: UserSetup | null,
): CarryChecklistItem[] {
  const items: CarryChecklistItem[] = [];
  const naqi = conditions.naqi.index;
  const { temp_c: tempC, feels_like_c: feelsLikeC, humidity_pct: humidityPct } =
    conditions.weather;

  const members = setup?.members ?? [];
  const hasOpenCommute =
    setup?.lifestyle.commute_mode === 'two_wheeler' ||
    setup?.lifestyle.commute_mode === 'auto_rickshaw' ||
    members.some(
      (m) =>
        m.commute_mode === 'two_wheeler' || m.commute_mode === 'auto_rickshaw',
    );
  const hasSensitiveRespiratory = members.some((m) =>
    m.conditions.some(
      (c) =>
        c === 'asthma' ||
        c === 'copd' ||
        c === 'allergies_sinusitis' ||
        c === 'heart_condition' ||
        c === 'pregnancy',
    ),
  );
  const hasSensitiveEyes = members.some((m) =>
    m.conditions.includes('sensitive_eyes'),
  );

  if (
    naqi >= 201 ||
    (naqi >= 150 && (hasOpenCommute || hasSensitiveRespiratory))
  ) {
    items.push({ id: 'n95_mask', label: 'N95 mask', icon: 'mask' });
  }

  if (naqi >= 101 && hasSensitiveEyes) {
    items.push({
      id: 'eye_care',
      label: 'Sunglasses / eye drops',
      icon: 'glasses',
    });
  }

  if (isRainWeatherCode(conditions.weather.weather_code)) {
    items.push({ id: 'umbrella', label: 'Umbrella', icon: 'umbrella' });
  }

  if (feelsLikeC <= 15) {
    items.push({ id: 'warm_layer', label: 'Warm layer', icon: 'jacket' });
  } else if (feelsLikeC >= 30) {
    items.push({
      id: 'breathable_layers',
      label: 'Breathable layers',
      icon: 'shirt',
    });
  }

  if (feelsLikeC >= 28 || (humidityPct >= 75 && tempC >= 26)) {
    items.push({ id: 'water_bottle', label: 'Water bottle', icon: 'bottle' });
  }

  if (items.length === 0) {
    return [
      { id: 'none_needed', label: 'No special gear needed', icon: 'check' },
    ];
  }

  return items.slice(0, 4);
}

const POLLUTANT_DISPLAY_LABELS: Record<string, string> = {
  pm2_5: 'PM2.5',
  pm25: 'PM2.5',
  pm10: 'PM10',
  no2: 'NO2',
  o3: 'O3',
  so2: 'SO2',
  co: 'CO',
  co_mg_m3: 'CO',
};

/**
 * Formats backend pollutant keys (e.g. `pm2_5`) into clean display labels (`PM2.5`).
 */
export function formatPollutantLabel(raw: string): string {
  const normalized = raw.trim().toLowerCase();
  return (
    POLLUTANT_DISPLAY_LABELS[normalized] ??
    raw.trim().replace(/_/g, '.').toUpperCase()
  );
}

export type MetricLevelTone = 'good' | 'moderate' | 'high' | 'severe' | 'neutral';

export interface PlainMetricItem {
  key: string;
  label: string;
  rawValue: string;
  level: string;
  levelTone: MetricLevelTone;
  impact: string;
}

export interface PlainMetricsSummary {
  livedSummary: string;
  metrics: PlainMetricItem[];
}

function getLivedSummary(conditions: ConditionsResponse): string {
  const index = conditions.naqi.index;
  const feelsLike = conditions.weather.feels_like_c;
  const coldNote =
    feelsLike <= 13.8
      ? ' Chilly air can also tighten airways and increase strain outdoors.'
      : '';

  if (index <= 50) {
    return `Air feels clean and light right now, with comfortable breathing for outdoor plans.${coldNote}`;
  }
  if (index <= 100) {
    return `Air feels mostly clear, though fine dust still sits above strict global targets for sensitive lungs.${coldNote}`;
  }
  if (index <= 200) {
    return `Fine dust is elevated — air may feel slightly hazy and irritate sensitive throats during brisk activity.${coldNote}`;
  }
  if (index <= 300) {
    return `Fine dust is well above safe levels — air may feel hazy and irritate eyes or throats during outdoor effort.${coldNote}`;
  }
  return `Air carries a heavy pollution load that can quickly strain breathing, even during brief outdoor trips.${coldNote}`;
}

function classifyPm25(value: number | null): Omit<PlainMetricItem, 'key' | 'label'> {
  if (value === null) {
    return {
      rawValue: 'N/A',
      level: 'Unavailable',
      levelTone: 'neutral',
      impact: 'Fine dust sensor reading is currently unavailable at this station.',
    };
  }
  const rounded = Math.round(value * 10) / 10;
  if (value <= 15) {
    return {
      rawValue: `${rounded} µg/m³`,
      level: 'Low',
      levelTone: 'good',
      impact: 'Meets strict global 24-hour targets and feels easy on the lungs.',
    };
  }
  if (value <= 60) {
    return {
      rawValue: `${rounded} µg/m³`,
      level: 'Moderate',
      levelTone: 'moderate',
      impact: 'Acceptable for routine errands, though still above strict WHO 24-hour guidelines.',
    };
  }
  if (value <= 90) {
    return {
      rawValue: `${rounded} µg/m³`,
      level: 'High',
      levelTone: 'high',
      impact: 'Microscopic particles reach deep into airways and can trigger coughing on exertion.',
    };
  }
  return {
    rawValue: `${rounded} µg/m³`,
    level: 'Very High',
    levelTone: 'severe',
    impact: 'Dense fine dust stresses lungs and heart; use a fitted N95 mask outdoors.',
  };
}

function classifyPm10(value: number | null): Omit<PlainMetricItem, 'key' | 'label'> {
  if (value === null) {
    return {
      rawValue: 'N/A',
      level: 'Unavailable',
      levelTone: 'neutral',
      impact: 'Coarse dust sensor reading is currently unavailable.',
    };
  }
  const rounded = Math.round(value * 10) / 10;
  if (value <= 50) {
    return {
      rawValue: `${rounded} µg/m³`,
      level: 'Low',
      levelTone: 'good',
      impact: 'Road and construction dust stays low with minimal nose or eye irritation.',
    };
  }
  if (value <= 100) {
    return {
      rawValue: `${rounded} µg/m³`,
      level: 'Moderate',
      levelTone: 'moderate',
      impact: 'Noticeable near busy roads or construction; rinse eyes if spending hours outside.',
    };
  }
  if (value <= 250) {
    return {
      rawValue: `${rounded} µg/m³`,
      level: 'High',
      levelTone: 'high',
      impact: 'Coarse road dust can quickly irritate eyes, nose, and throat during commutes.',
    };
  }
  return {
    rawValue: `${rounded} µg/m³`,
    level: 'Very High',
    levelTone: 'severe',
    impact: 'Heavy airborne grit; keep windows closed and shield eyes and airways outside.',
  };
}

function classifyNo2(value: number | null): Omit<PlainMetricItem, 'key' | 'label'> {
  if (value === null) {
    return {
      rawValue: 'N/A',
      level: 'Unavailable',
      levelTone: 'neutral',
      impact: 'Traffic gas sensor reading is currently unavailable.',
    };
  }
  const rounded = Math.round(value * 10) / 10;
  if (value <= 40) {
    return {
      rawValue: `${rounded} µg/m³`,
      level: 'Low',
      levelTone: 'good',
      impact: 'Vehicle exhaust levels are low and unlikely to aggravate airways.',
    };
  }
  if (value <= 80) {
    return {
      rawValue: `${rounded} µg/m³`,
      level: 'Moderate',
      levelTone: 'moderate',
      impact: 'Moderate roadside exhaust; avoid lingering right beside heavy traffic lanes.',
    };
  }
  if (value <= 180) {
    return {
      rawValue: `${rounded} µg/m³`,
      level: 'High',
      levelTone: 'high',
      impact: 'Elevated traffic fumes can trigger wheezing in people with asthma or bronchitis.',
    };
  }
  return {
    rawValue: `${rounded} µg/m³`,
    level: 'Very High',
    levelTone: 'severe',
    impact: 'Strong traffic exhaust buildup; stay clear of congested junctions.',
  };
}

function classifyO3(value: number | null): Omit<PlainMetricItem, 'key' | 'label'> {
  if (value === null) {
    return {
      rawValue: 'N/A',
      level: 'Unavailable',
      levelTone: 'neutral',
      impact: 'Ground ozone sensor reading is currently unavailable.',
    };
  }
  const rounded = Math.round(value * 10) / 10;
  if (value <= 50) {
    return {
      rawValue: `${rounded} µg/m³`,
      level: 'Low',
      levelTone: 'good',
      impact: 'Ground ozone is low and comfortable for deep breathing outdoors.',
    };
  }
  if (value <= 100) {
    return {
      rawValue: `${rounded} µg/m³`,
      level: 'Moderate',
      levelTone: 'moderate',
      impact: 'Mild afternoon ozone; sensitive lungs may feel slight throat dryness.',
    };
  }
  if (value <= 168) {
    return {
      rawValue: `${rounded} µg/m³`,
      level: 'High',
      levelTone: 'high',
      impact: 'Elevated ozone can make deep breaths feel tight during sunny afternoon workouts.',
    };
  }
  return {
    rawValue: `${rounded} µg/m³`,
    level: 'Very High',
    levelTone: 'severe',
    impact: 'High ground ozone irritates airways quickly; move workouts indoors.',
  };
}

function classifyTemperature(
  tempC: number,
  feelsLikeC: number,
): Omit<PlainMetricItem, 'key' | 'label'> {
  const rawValue = `${tempC}°C (feels ${feelsLikeC}°C)`;
  if (feelsLikeC <= 13.8) {
    return {
      rawValue,
      level: 'Cold',
      levelTone: 'high',
      impact: 'Cold air constricts airways and raises cardiovascular effort; layer up well.',
    };
  }
  if (feelsLikeC <= 28) {
    return {
      rawValue,
      level: 'Comfortable',
      levelTone: 'good',
      impact: 'Thermal conditions feel comfortable for walking and light outdoor chores.',
    };
  }
  if (feelsLikeC <= 35) {
    return {
      rawValue,
      level: 'Warm',
      levelTone: 'moderate',
      impact: 'Warmth increases fluid loss; carry water if spending more than 30 minutes out.',
    };
  }
  return {
    rawValue,
    level: 'Hot',
    levelTone: 'severe',
    impact: 'High heat stress; limit strenuous midday activity and hydrate regularly.',
  };
}

function classifyHumidity(
  humidityPct: number,
): Omit<PlainMetricItem, 'key' | 'label'> {
  const rawValue = `${humidityPct}%`;
  if (humidityPct < 35) {
    return {
      rawValue,
      level: 'Dry',
      levelTone: 'moderate',
      impact: 'Dry air can parch nasal passages and throats; stay hydrated indoors.',
    };
  }
  if (humidityPct <= 65) {
    return {
      rawValue,
      level: 'Comfortable',
      levelTone: 'good',
      impact: 'Balanced moisture keeps breathing comfortable without trapping heavy haze.',
    };
  }
  if (humidityPct <= 80) {
    return {
      rawValue,
      level: 'Humid',
      levelTone: 'moderate',
      impact: 'Damp air slows sweat cooling and can help dust linger closer to the ground.',
    };
  }
  return {
    rawValue,
    level: 'Very Humid',
    levelTone: 'high',
    impact: 'High moisture makes air feel muggy and traps winter mist or smog near street level.',
  };
}

function classifyWind(windKph: number): Omit<PlainMetricItem, 'key' | 'label'> {
  const rawValue = `${windKph} km/h`;
  if (windKph < 6) {
    return {
      rawValue,
      level: 'Calm',
      levelTone: 'high',
      impact: 'Still air traps smoke and vehicle exhaust near ground level instead of clearing it.',
    };
  }
  if (windKph <= 15) {
    return {
      rawValue,
      level: 'Light Breeze',
      levelTone: 'moderate',
      impact: 'Gentle airflow disperses some surface pollutants gradually through the day.',
    };
  }
  if (windKph <= 28) {
    return {
      rawValue,
      level: 'Breezy',
      levelTone: 'good',
      impact: 'Steady breeze helps sweep away stagnant smog and refresh outdoor air.',
    };
  }
  return {
    rawValue,
    level: 'Windy',
    levelTone: 'moderate',
    impact: 'Strong gusts disperse smoke quickly but can kick up loose roadside dust.',
  };
}

/**
 * Translates raw pollutant and weather measurements into plain-English labels,
 * severity tags, and lived-experience impact sentences.
 */
export function buildPlainMetrics(
  conditions: ConditionsResponse,
): PlainMetricsSummary {
  const { pollutants, weather } = conditions;
  return {
    livedSummary: getLivedSummary(conditions),
    metrics: [
      {
        key: 'pm2_5',
        label: 'Fine dust (PM2.5)',
        ...classifyPm25(pollutants.pm2_5),
      },
      {
        key: 'pm10',
        label: 'Coarse dust (PM10)',
        ...classifyPm10(pollutants.pm10),
      },
      {
        key: 'no2',
        label: 'Traffic gas (NO₂)',
        ...classifyNo2(pollutants.no2),
      },
      {
        key: 'o3',
        label: 'Ground ozone (O₃)',
        ...classifyO3(pollutants.o3),
      },
      {
        key: 'feels_like',
        label: 'Temperature & feels like',
        ...classifyTemperature(weather.temp_c, weather.feels_like_c),
      },
      {
        key: 'humidity',
        label: 'Humidity',
        ...classifyHumidity(weather.humidity_pct),
      },
      {
        key: 'wind',
        label: 'Wind',
        ...classifyWind(weather.wind_kph),
      },
    ],
  };
}
