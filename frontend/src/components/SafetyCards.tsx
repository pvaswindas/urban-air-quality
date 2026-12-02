import { format12HourRange } from '../lib/time';
import type {
  MemberAlert,
  MemberAlertStatus,
  NaqiResult,
  SafetyFlags,
  WeatherSnapshot,
} from '../types/conditions';

interface VerdictCardProps {
  naqi: NaqiResult;
  safety: SafetyFlags;
  weather: WeatherSnapshot;
}

interface ColdBannerProps {
  safety: SafetyFlags;
  weather: WeatherSnapshot;
}

const MASK_LABELS: Record<SafetyFlags['mask_tier'], string> = {
  none: 'No mask required',
  optional_sensitive: 'N95 optional (sensitive)',
  n95_recommended: 'N95 / FFP2 recommended',
  n95_mandatory: 'N95 / FFP2 mandatory',
};

function getVerdict(naqiIndex: number): {
  label: string;
  detail: string;
  badgeClass: string;
} {
  if (naqiIndex <= 100) {
    return {
      label: 'Go outdoors',
      detail: 'Air quality is acceptable for most outdoor activities.',
      badgeClass: 'status-badge-good',
    };
  }
  if (naqiIndex <= 200) {
    return {
      label: 'Use caution',
      detail: 'Prefer the best outdoor window and shorten intense exertion.',
      badgeClass: 'status-badge-moderate',
    };
  }
  return {
    label: 'Stay indoors',
    detail: 'High particulate load. Keep windows sealed and wear N95 outside.',
    badgeClass: 'status-badge-verypoor',
  };
}

/**
 * Instant action verdict card showing Go/Caution/Stay Indoors verdict,
 * mask tier, weather stats, and ventilation guidance.
 */
export function VerdictCard({
  naqi,
  safety,
  weather,
}: VerdictCardProps): JSX.Element {
  const verdict = getVerdict(naqi.index);

  return (
    <div className="surface-card flex h-full flex-col justify-between rounded-3xl border border-line bg-card p-5 sm:p-6">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${verdict.badgeClass}`}
          >
            {verdict.label}
          </span>
          <span className="rounded-full border border-line bg-elevated px-3 py-1 text-xs font-medium text-ink">
            {MASK_LABELS[safety.mask_tier]}
          </span>
        </div>

        <p className="mt-3.5 text-sm leading-relaxed text-ink">
          {verdict.detail}
        </p>

        <dl className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-2xl border border-line bg-elevated/70 p-3">
            <dt className="text-[11px] text-ink-muted">Temp</dt>
            <dd className="tabular-nums mt-0.5 font-display text-base font-bold text-ink">
              {weather.temp_c}°C
            </dd>
          </div>
          <div className="rounded-2xl border border-line bg-elevated/70 p-3">
            <dt className="text-[11px] text-ink-muted">Feels like</dt>
            <dd className="tabular-nums mt-0.5 font-display text-base font-bold text-ink">
              {weather.feels_like_c}°C
            </dd>
          </div>
          <div className="rounded-2xl border border-line bg-elevated/70 p-3">
            <dt className="text-[11px] text-ink-muted">Humidity</dt>
            <dd className="tabular-nums mt-0.5 font-display text-base font-bold text-ink">
              {weather.humidity_pct}%
            </dd>
          </div>
          <div className="rounded-2xl border border-line bg-elevated/70 p-3">
            <dt className="text-[11px] text-ink-muted">Wind</dt>
            <dd className="tabular-nums mt-0.5 font-display text-base font-bold text-ink">
              {weather.wind_kph} km/h
            </dd>
          </div>
        </dl>
      </div>

      <div className="mt-4 rounded-2xl border border-line bg-elevated/70 p-3.5">
        <p className="text-xs font-semibold text-accent-text">
          Ventilation window
        </p>
        <p className="mt-1 text-xs leading-relaxed text-ink-muted">
          {safety.ventilation_window.includes(' to ')
            ? `Open windows briefly between ${format12HourRange(
                safety.ventilation_window.split(' to ')[0],
                safety.ventilation_window.split(' to ')[1],
              )} when outdoor air is cleanest.`
            : safety.ventilation_guidance}
        </p>
      </div>
    </div>
  );
}

/**
 * High-contrast Cold Wave & CO Heating danger banner rendered prominently
 * whenever cold_alert is active or co_heating_warning is true.
 */
export function ColdCoBanner({
  safety,
  weather,
}: ColdBannerProps): JSX.Element | null {
  if (safety.cold_alert === 'none' && !safety.co_heating_warning) {
    return null;
  }

  return (
    <section
      role="alert"
      aria-label="Cold wave and carbon monoxide safety warning"
      className="status-badge-verypoor rounded-2xl border-2 p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-2.5 w-2.5 animate-pulse rounded-full bg-rose-500" />
          <span className="rounded-full bg-rose-600 px-3 py-0.5 text-xs font-bold uppercase tracking-wide text-white">
            {safety.cold_alert === 'severe_cold'
              ? 'Severe cold & CO hazard'
              : 'Cold wave & CO heating alert'}
          </span>
        </div>
        <span className="text-xs font-semibold text-ink">
          Temp {weather.temp_c}°C · Feels like {weather.feels_like_c}°C
        </span>
      </div>

      {safety.co_safety_notes.length > 0 && (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-ink">
          {safety.co_safety_notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

const ALERT_BADGE_META: Record<
  MemberAlertStatus,
  { label: string; style: string }
> = {
  safe: {
    label: 'Safe',
    style: 'status-badge-good',
  },
  caution: {
    label: 'Use caution',
    style: 'status-badge-moderate',
  },
  mask_needed: {
    label: 'Mask needed',
    style: 'status-badge-poor',
  },
  stay_indoors: {
    label: 'Stay indoors',
    style: 'status-badge-verypoor',
  },
};

interface HouseholdShieldProps {
  memberAlerts: MemberAlert[];
}

/**
 * Compact Household Protection strip displaying per-member status pills and
 * 1-sentence actionable guidance.
 */
export function HouseholdShield({
  memberAlerts,
}: HouseholdShieldProps): JSX.Element | null {
  if (memberAlerts.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="household-protection-heading"
      className="surface-card rounded-3xl border border-line bg-card p-5 sm:p-6"
    >
      <h2
        id="household-protection-heading"
        className="font-display text-base font-semibold text-ink"
      >
        Household protection
      </h2>
      <div className="mt-3 flex gap-3 overflow-x-auto pb-1 sm:grid sm:grid-cols-2 sm:overflow-visible lg:grid-cols-3">
        {memberAlerts.map((alert) => {
          const meta = ALERT_BADGE_META[alert.status];
          return (
            <div
              key={`${alert.member_name}-${alert.relationship}`}
              className="min-w-[230px] shrink-0 rounded-2xl border border-line bg-elevated/60 p-3.5 sm:min-w-0 sm:shrink"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-sm font-semibold text-ink">
                  {alert.member_name}
                </span>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.style}`}
                >
                  {meta.label}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                {alert.guidance}
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
