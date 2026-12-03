import { useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Info,
  MessageSquare,
  Sparkles,
  ThermometerSnowflake,
  Wind,
} from 'lucide-react';
import {
  buildPlainMetrics,
  formatPollutantLabel,
  type MetricLevelTone,
} from '../lib/plainMetrics';
import { useDisplayPreferences } from '../lib/preferences';
import { format12HourRange } from '../lib/time';
import {
  buildHouseholdContextPill,
  buildNextUpBriefing,
  buildPersonalCall,
  buildWakingHoursSummary,
  getCpcbBandMeta,
  getDispersionMeta,
} from '../lib/todayBriefing';
import type {
  ConditionsResponse,
  MapStation,
  PlanResponse,
  TimelineResponse,
  UserSetup,
} from '../types/conditions';
import type { LocationTarget, UserProfile } from '../types/profile';
import { AirQualityMapCard } from '../components/AirQualityMapCard';
import { HeroAtmosphere } from '../components/HeroAtmosphere';
import { QuickVerdictCard } from '../components/QuickVerdictCard';
import { ColdCoBanner, HouseholdShield } from '../components/SafetyCards';

interface TodayViewProps {
  activeTarget: LocationTarget;
  profile: UserProfile;
  accountSetup: UserSetup | null;
  conditions: ConditionsResponse;
  plan: PlanResponse;
  timeline: TimelineResponse | null;
  headingText: string;
  isSoloMode: boolean;
  selectedMemberFilter: string | null;
  onSelectMemberFilter: (memberName: string | null) => void;
  onOpenDayPlan: () => void;
  onOpenHousehold: () => void;
  onOpenAssistant: (initialPrompt?: string) => void;
  onOpenFullMap: (
    initialStations: MapStation[],
    selectedStation?: MapStation,
  ) => void;
  getAuthHeaders: () => Promise<Record<string, string>>;
}

const CPCB_SPECTRUM_SEGMENTS: ReadonlyArray<{
  label: string;
  widthPct: number;
  color: string;
}> = [
  { label: 'Good (0-50)', widthPct: 10, color: '#10b981' },
  { label: 'Satisfactory (51-100)', widthPct: 10, color: '#84cc16' },
  { label: 'Moderate (101-200)', widthPct: 20, color: '#f59e0b' },
  { label: 'Poor (201-300)', widthPct: 20, color: '#f97316' },
  { label: 'Very Poor (301-400)', widthPct: 20, color: '#f43f5e' },
  { label: 'Severe (401-500)', widthPct: 20, color: '#dc2626' },
];

const CPCB_PM25_SAFE_LIMIT = 60;
const CPCB_PM25_BAR_MAX = 180;

function getMetricToneBadgeClass(tone: MetricLevelTone): string {
  switch (tone) {
    case 'good':
      return 'status-badge-good';
    case 'moderate':
      return 'status-badge-moderate';
    case 'high':
      return 'status-badge-poor';
    case 'severe':
      return 'status-badge-verypoor';
    default:
      return 'border-line bg-elevated text-ink-muted';
  }
}

function getSensorProvenanceLabel(conditions: ConditionsResponse): string {
  if (!conditions.is_fallback) {
    const dist = conditions.location.sensor_distance_km;
    return dist !== null
      ? `Live local sensor · ${dist} km`
      : 'Live local sensor';
  }
  return 'Regional forecast';
}

function formatVentilationSlot(conditions: ConditionsResponse): {
  windowText: string;
  actionNote: string;
} {
  const ventSlot = conditions.hourly_window.ventilation_window_slot ?? null;
  const rawWindow = conditions.safety.ventilation_window;
  let windowText = 'Brief midday slot';

  if (ventSlot !== null) {
    windowText = format12HourRange(ventSlot.start_time, ventSlot.end_time);
  } else if (rawWindow.includes(' to ')) {
    const [start, end] = rawWindow.split(' to ');
    windowText = format12HourRange(start, end);
  }

  const actionNote =
    conditions.naqi.index <= 200
      ? 'Open windows 20 mins max'
      : 'Keep windows shut; filter indoors';

  return { windowText, actionNote };
}

function getComfortTakeaway(feelsLikeC: number, humidityPct: number): string {
  if (feelsLikeC <= 13.8) {
    return 'Chilly air can tighten airways — cover chest and nose outdoors';
  }
  if (feelsLikeC <= 18) {
    return 'Cool air feels brisk — wear a light extra layer early or late';
  }
  if (humidityPct > 80) {
    return 'High moisture traps haze closer to street level';
  }
  if (humidityPct < 35) {
    return 'Dry air can parch nose and throat — keep water handy';
  }
  return 'Comfortable temperature and humidity for steady breathing';
}

/**
 * Calm, assistant-first Phase 2 loading skeleton matching the 12-col + strip + 4-card bento geometry.
 */
export function TodaySkeleton(): JSX.Element {
  return (
    <div
      aria-label="Loading daily air quality briefing"
      className="space-y-4 sm:space-y-6"
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="skeleton-shimmer h-80 rounded-3xl border border-line lg:col-span-5" />
        <div className="skeleton-shimmer h-80 rounded-3xl border border-line lg:col-span-7" />
      </div>
      <div className="skeleton-shimmer h-40 rounded-3xl border border-line" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="skeleton-shimmer h-36 rounded-2xl border border-line" />
        <div className="skeleton-shimmer h-36 rounded-2xl border border-line" />
        <div className="skeleton-shimmer h-36 rounded-2xl border border-line" />
        <div className="skeleton-shimmer h-36 rounded-2xl border border-line" />
      </div>
    </div>
  );
}

/**
 * Phase 2 redesigned "Today" daily briefing:
 * 1. Top 12-col split: Personal Briefing Hero Card (left) + Next Up & Precautions (right)
 * 2. Full-width Waking-Hours Air Strip (5 AM – 9 PM)
 * 3. 4-card Winter & Dispersion Bento Grid
 * 4. Cold/CO safety alerts, Household Shield, Quick Verdicts, and full metric explainer
 */
export function TodayView({
  activeTarget,
  profile,
  accountSetup,
  conditions,
  plan,
  timeline,
  headingText,
  isSoloMode,
  selectedMemberFilter,
  onSelectMemberFilter,
  onOpenDayPlan,
  onOpenHousehold,
  onOpenAssistant,
  onOpenFullMap,
  getAuthHeaders,
}: TodayViewProps): JSX.Element {
  const { formatTemp, airScale } = useDisplayPreferences();
  const [showMetricDetails, setShowMetricDetails] = useState<boolean>(false);
  const [checkedChips, setCheckedChips] = useState<Record<string, boolean>>({});

  const householdPill = buildHouseholdContextPill(accountSetup, profile);
  const bandMeta = getCpcbBandMeta(conditions.naqi.index);
  const personalCall = buildPersonalCall(conditions);
  const dispersion = getDispersionMeta(
    conditions.weather.wind_kph,
    conditions.weather.wind_direction_deg,
    {
      feelsLikeC: conditions.weather.feels_like_c,
      humidityPct: conditions.weather.humidity_pct,
      dominantPollutant: conditions.naqi.dominant_pollutant,
    },
  );
  const nextUp = buildNextUpBriefing(conditions, plan, accountSetup, profile);
  const wakingSummary = buildWakingHoursSummary(conditions);
  const ventInfo = formatVentilationSlot(conditions);
  const plainMetrics = buildPlainMetrics(conditions);

  const memberAlerts = plan.member_alerts ?? [];
  const visibleMemberAlerts =
    selectedMemberFilter === null
      ? memberAlerts
      : memberAlerts.filter((m) => m.member_name === selectedMemberFilter);

  const markerLeftPct = Math.min(
    98,
    Math.max(2, (conditions.naqi.index / 500) * 100),
  );

  const pm25Value = conditions.pollutants.pm2_5;
  const pm25Rounded = pm25Value !== null ? Math.round(pm25Value * 10) / 10 : null;
  const pm25BarPct =
    pm25Value !== null
      ? Math.min(100, Math.max(4, (pm25Value / CPCB_PM25_BAR_MAX) * 100))
      : 0;
  const safeLimitMarkerPct = (CPCB_PM25_SAFE_LIMIT / CPCB_PM25_BAR_MAX) * 100;

  const isWinterChill =
    conditions.weather.feels_like_c <= 15 ||
    conditions.safety.cold_alert !== 'none';

  const toggleChip = (id: string): void => {
    setCheckedChips((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="min-w-0 space-y-5 sm:space-y-6">
      {activeTarget.kind === 'live' &&
        timeline?.travel_alert?.away_from_home === true && (
          <div className="status-badge-moderate flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-2.5 text-xs">
            <span>{timeline.travel_alert.summary}</span>
            <span className="tabular-nums font-semibold">
              Here: NAQI {timeline.travel_alert.current_naqi} ·{' '}
              {timeline.travel_alert.home_label}: NAQI{' '}
              {timeline.travel_alert.home_naqi}
            </span>
          </div>
        )}

      {/* 1. Top 12-Column Split Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Personal Briefing Hero Card */}
        <section
          aria-labelledby="hero-naqi-heading"
          className="surface-card relative flex flex-col justify-between gap-4 overflow-hidden rounded-3xl border border-line bg-card p-5 sm:p-6 lg:col-span-5"
        >
          <HeroAtmosphere
            naqiIndex={conditions.naqi.index}
            bandLabel={bandMeta.label}
            windKph={conditions.weather.wind_kph}
          />
          <div className="relative z-10 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                data-testid="hero-household-pill"
                onClick={onOpenHousehold}
                className="inline-flex min-h-[28px] max-w-full items-center gap-1.5 rounded-full border border-line bg-elevated px-3 py-1 text-[11px] font-medium text-ink transition hover:border-accent/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              >
                <Sparkles
                  aria-hidden="true"
                  className="h-3 w-3 shrink-0 text-accent-text"
                />
                <span className="truncate">{householdPill.label}</span>
              </button>

              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                  conditions.is_fallback
                    ? 'status-badge-moderate'
                    : 'status-badge-good'
                }`}
              >
                {getSensorProvenanceLabel(conditions)}
              </span>
            </div>

            <div>
              <h1
                id="hero-naqi-heading"
                className="font-display text-lg font-bold tracking-tight text-ink sm:text-xl"
              >
                {headingText}
              </h1>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 rounded-full ${bandMeta.dotClass}`}
                  />
                  <span>CURRENT AIR QUALITY</span>
                </span>
                <span aria-hidden="true">·</span>
                <span>CPCB NAQI</span>
                <span aria-hidden="true">·</span>
                <span>
                  {formatPollutantLabel(conditions.naqi.dominant_pollutant)}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-baseline gap-3">
              <span
                data-testid="hero-naqi-score"
                className="tabular-nums font-display text-5xl font-extrabold tracking-tight text-ink sm:text-6xl"
              >
                {airScale === 'pm25' && pm25Rounded !== null
                  ? pm25Rounded
                  : conditions.naqi.index}
              </span>
              {airScale === 'pm25' && pm25Rounded !== null && (
                <span className="text-xs font-semibold text-ink-muted">
                  µg/m³ PM2.5 · NAQI {conditions.naqi.index}
                </span>
              )}
              <span
                data-testid="hero-naqi-band"
                className={`rounded-full border px-3 py-1 text-xs font-bold ${bandMeta.badgeClass}`}
              >
                {bandMeta.label}
              </span>
            </div>

            {/* Horizontal CPCB NAQI Spectrum Bar (0 to 500+) */}
            <div className="space-y-1.5 pt-1">
              <div
                aria-label={`CPCB NAQI spectrum showing ${conditions.naqi.index} out of 500`}
                className="relative h-2.5 w-full rounded-full bg-elevated"
              >
                <div className="flex h-full w-full overflow-hidden rounded-full">
                  {CPCB_SPECTRUM_SEGMENTS.map((seg) => (
                    <span
                      key={seg.label}
                      title={seg.label}
                      style={{
                        width: `${seg.widthPct}%`,
                        backgroundColor: seg.color,
                      }}
                      className="h-full opacity-85"
                    />
                  ))}
                </div>
                <span
                  aria-hidden="true"
                  style={{
                    left: `${markerLeftPct}%`,
                    boxShadow: `0 0 10px ${bandMeta.barColor}`,
                  }}
                  className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-ink"
                />
              </div>
              <div className="flex justify-between text-[10px] font-medium tabular-nums text-ink-muted">
                <span>0</span>
                <span>100</span>
                <span>200</span>
                <span>300</span>
                <span>400</span>
                <span>500+</span>
              </div>
            </div>

            <p className="text-sm font-medium leading-relaxed text-ink">
              {personalCall}
            </p>
          </div>

          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs text-ink-muted">
            <span className="tabular-nums">
              {formatTemp(conditions.weather.temp_c)} (feels{' '}
              {formatTemp(conditions.weather.feels_like_c)})
            </span>
            <span className="tabular-nums">
              Wind {conditions.weather.wind_kph} km/h · Dispersion:{' '}
              <strong className="font-semibold text-ink">
                {dispersion.level}
              </strong>
            </span>
          </div>
        </section>

        {/* Right: Proactive Next Up & Precautions Card */}
        <section
          aria-labelledby="next-up-heading"
          className="surface-card flex flex-col justify-between gap-4 rounded-3xl border border-line bg-card p-5 sm:p-6 lg:col-span-7"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p
                id="next-up-heading"
                className="text-[11px] font-bold uppercase tracking-wider text-ink-muted"
              >
                {nextUp.headerLabel}
              </p>
              <span
                className={`rounded-full border px-3 py-1 text-xs font-bold ${nextUp.statusClass}`}
              >
                {nextUp.statusLabel}
              </span>
            </div>

            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-display text-xl font-bold tracking-tight text-ink sm:text-2xl">
                  {nextUp.headline}
                </h2>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-elevated px-3 py-1 text-xs font-semibold tabular-nums text-ink">
                  <Clock
                    aria-hidden="true"
                    className="h-3.5 w-3.5 text-accent-text"
                  />
                  <span>{nextUp.timeLabel}</span>
                </span>
              </div>
              <p className="mt-2 rounded-2xl border border-line bg-elevated/60 px-3.5 py-2.5 text-xs leading-relaxed text-ink-muted">
                {nextUp.fallbackLine}
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Tap to mark ready
              </p>
              <div
                role="group"
                aria-label="Actionable precautions checklist"
                className="flex flex-wrap gap-2"
              >
                {nextUp.chips.map((chip) => {
                  const checked = Boolean(checkedChips[chip.id]);
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      aria-pressed={checked}
                      onClick={() => toggleChip(chip.id)}
                      className={`inline-flex min-h-[40px] items-center gap-2 rounded-2xl border px-3.5 py-2 text-left text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                        checked
                          ? 'border-accent bg-accent text-accent-ink shadow-sm'
                          : 'border-line bg-elevated/70 text-ink hover:border-accent/50 hover:bg-elevated'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                          checked
                            ? 'border-accent-ink bg-accent-ink text-accent'
                            : 'border-ink-muted/40'
                        }`}
                      >
                        {checked && <Check className="h-3 w-3 stroke-[3]" />}
                      </span>
                      <span>{chip.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted">
              <MessageSquare
                aria-hidden="true"
                className="h-3.5 w-3.5 text-accent-text"
              />
              <span>Quick ask:</span>
            </span>
            <div className="flex flex-wrap gap-1.5">
              {nextUp.quickAsks.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => onOpenAssistant(prompt)}
                  className="min-h-[34px] rounded-full border border-line bg-elevated/70 px-3 py-1 text-xs font-medium text-ink transition hover:border-accent hover:bg-accent/15 hover:text-accent-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* 2. Full-Width Daytime Hourly Air Strip (5 AM – 9 PM) */}
      <section
        aria-labelledby="waking-hours-heading"
        className="surface-card rounded-3xl border border-line bg-card p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="waking-hours-heading"
            className="text-xs font-bold uppercase tracking-wider text-ink-muted"
          >
            TODAY&apos;S HOURLY AIR
          </h2>
          <span className="text-xs text-ink-muted">
            Hourly air &amp; wind
          </span>
        </div>

        {wakingSummary.slots.length > 0 ? (
          <div className="mt-4 flex gap-2.5 overflow-x-auto pb-1 no-scrollbar lg:grid lg:grid-cols-9 lg:overflow-visible lg:pb-0">
            {wakingSummary.slots.map((slot) => (
              <div
                key={slot.hour24}
                data-testid={`waking-slot-${slot.hour24}`}
                className={`flex min-w-[108px] shrink-0 flex-col justify-between gap-2 rounded-2xl border p-3 transition lg:min-w-0 lg:shrink ${
                  slot.isPast ? 'opacity-50 ' : ''
                }${
                  slot.isBest
                    ? 'border-accent bg-accent/10'
                    : slot.isNow
                      ? 'border-ink/35 bg-elevated'
                      : 'border-line bg-elevated/55'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-display text-xs font-bold text-ink">
                    {slot.timeLabel}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 shrink-0 rounded-full ${slot.band.dotClass}`}
                  />
                </div>

                {(slot.isNow || slot.isBest) && (
                  <div className="flex flex-wrap gap-1">
                    {slot.isNow && slot.isBest ? (
                      <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold text-accent-ink">
                        Now · Best
                      </span>
                    ) : (
                      <>
                        {slot.isNow && (
                          <span className="rounded-full bg-ink px-2 py-0.5 text-[10px] font-bold text-surface">
                            Now
                          </span>
                        )}
                        {slot.isBest && (
                          <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold text-accent-ink">
                            Best Window
                          </span>
                        )}
                      </>
                    )}
                  </div>
                )}

                <div>
                  <p className="tabular-nums font-display text-lg font-extrabold text-ink">
                    {slot.naqi}
                  </p>
                  <p className="truncate text-[11px] font-semibold text-ink-muted">
                    {slot.band.label}
                  </p>
                </div>

                <p className="tabular-nums text-[11px] text-ink-muted">
                  {slot.windKph !== null ? `${slot.windKph} km/h` : 'Wind —'}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-xs text-ink-muted">
            Today&apos;s hourly forecast is temporarily unavailable.
          </p>
        )}

        <p className="mt-3.5 border-t border-line pt-3 text-xs leading-relaxed text-ink-muted">
          {wakingSummary.trendNote}
        </p>
      </section>

      {/* 3. 4-Card Winter & Dispersion Bento Grid */}
      <section
        aria-label="Winter and dispersion breakdown"
        className="grid grid-cols-2 gap-4 lg:grid-cols-4"
      >
        {/* Card 1: PM2.5 */}
        <article className="surface-card flex flex-col justify-between gap-3 rounded-2xl border border-line bg-card p-4 sm:p-5">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
              PM2.5
            </p>
            <p className="tabular-nums mt-1.5 font-display text-2xl font-extrabold text-ink">
              {pm25Rounded !== null ? `${pm25Rounded} µg/m³` : 'N/A'}
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="relative h-2 w-full rounded-full bg-elevated">
              <div
                style={{ width: `${pm25BarPct}%` }}
                className={`h-full rounded-full ${
                  pm25Value !== null && pm25Value <= CPCB_PM25_SAFE_LIMIT
                    ? 'bg-emerald-500'
                    : 'bg-accent'
                }`}
              />
              <span
                aria-hidden="true"
                title="CPCB 24h safe limit: 60 µg/m³"
                style={{ left: `${safeLimitMarkerPct}%` }}
                className="absolute -top-0.5 h-3 w-0.5 bg-ink"
              />
            </div>
            <p className="text-[11px] font-medium text-ink-muted">
              CPCB 24h limit: 60 µg/m³
            </p>
          </div>

          <p className="text-xs leading-relaxed text-ink-muted">
            {pm25Value === null
              ? 'Fine dust reading unavailable right now.'
              : pm25Value <= CPCB_PM25_SAFE_LIMIT
                ? 'Within India’s 60 µg/m³ 24-hour standard.'
                : 'Above 60 µg/m³ limit — fine dust strains lungs.'}
          </p>
        </article>

        {/* Card 2: WIND */}
        <article className="surface-card flex flex-col justify-between gap-3 rounded-2xl border border-line bg-card p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                WIND
              </p>
              <p className="tabular-nums mt-1.5 font-display text-2xl font-extrabold text-ink">
                {conditions.weather.wind_kph} km/h
              </p>
              <p className="mt-0.5 text-xs font-semibold text-accent-text">
                {dispersion.cardinal !== null
                  ? `From ${dispersion.cardinal}`
                  : `Dispersion: ${dispersion.level}`}
              </p>
            </div>

            <svg
              viewBox="0 0 44 44"
              aria-hidden="true"
              className="h-10 w-10 shrink-0 text-ink-muted"
            >
              <circle
                cx="22"
                cy="22"
                r="19"
                fill="none"
                stroke="currentColor"
                strokeOpacity="0.28"
                strokeWidth="1.5"
              />
              <text
                x="22"
                y="9"
                textAnchor="middle"
                fill="currentColor"
                fontSize="6"
                fontWeight="700"
              >
                N
              </text>
              <g
                transform={`rotate(${conditions.weather.wind_direction_deg ?? 0} 22 22)`}
              >
                <polygon
                  points="22,10 26,25 22,22 18,25"
                  fill="var(--accent-bg)"
                />
              </g>
            </svg>
          </div>

          <p className="text-xs leading-relaxed text-ink-muted">
            {dispersion.takeaway} · Dispersion:{' '}
            <strong className="font-semibold text-ink">
              {dispersion.level}
            </strong>
          </p>
        </article>

        {/* Card 3: INDOOR VENTILATION */}
        <article className="surface-card flex flex-col justify-between gap-3 rounded-2xl border border-line bg-card p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                INDOOR VENTILATION
              </p>
              <p className="tabular-nums mt-1.5 font-display text-lg font-extrabold leading-snug text-ink sm:text-xl">
                {ventInfo.windowText}
              </p>
            </div>
            <Wind
              aria-hidden="true"
              className="h-4 w-4 shrink-0 text-accent-text"
            />
          </div>

          <p className="text-xs leading-relaxed text-ink-muted">
            {ventInfo.actionNote}
          </p>
        </article>

        {/* Card 4: WINTER CHILL / COMFORT */}
        <article className="surface-card flex flex-col justify-between gap-3 rounded-2xl border border-line bg-card p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                {isWinterChill ? 'WINTER CHILL' : 'COMFORT'}
              </p>
              <p className="tabular-nums mt-1.5 font-display text-2xl font-extrabold text-ink">
                Feels {formatTemp(conditions.weather.feels_like_c)}
              </p>
              <p className="tabular-nums mt-0.5 text-xs font-semibold text-ink-muted">
                Humidity {conditions.weather.humidity_pct}%
              </p>
            </div>
            <ThermometerSnowflake
              aria-hidden="true"
              className="h-4 w-4 shrink-0 text-accent-text"
            />
          </div>

          <p className="text-xs leading-relaxed text-ink-muted">
            {getComfortTakeaway(
              conditions.weather.feels_like_c,
              conditions.weather.humidity_pct,
            )}
          </p>
        </article>
      </section>

      {/* 4. Lazy-Loaded Air Quality Map Preview Card */}
      <AirQualityMapCard
        conditions={conditions}
        onOpenFullMap={onOpenFullMap}
      />

      <ColdCoBanner
        safety={conditions.safety}
        weather={conditions.weather}
      />

      {!isSoloMode && memberAlerts.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-ink-muted">
              Filter by person:
            </span>
            <button
              type="button"
              onClick={() => onSelectMemberFilter(null)}
              aria-pressed={selectedMemberFilter === null}
              className={`min-h-[34px] rounded-full border px-3 py-1 text-xs font-medium transition ${
                selectedMemberFilter === null
                  ? 'border-accent bg-accent text-accent-ink'
                  : 'border-line bg-card text-ink-muted hover:text-ink'
              }`}
            >
              All
            </button>
            {memberAlerts.map((alert) => {
              const active = selectedMemberFilter === alert.member_name;
              return (
                <button
                  key={`${alert.member_name}-${alert.relationship}`}
                  type="button"
                  onClick={() =>
                    onSelectMemberFilter(active ? null : alert.member_name)
                  }
                  aria-pressed={active}
                  className={`min-h-[34px] rounded-full border px-3 py-1 text-xs font-medium transition ${
                    active
                      ? 'border-accent bg-accent text-accent-ink'
                      : 'border-line bg-card text-ink-muted hover:text-ink'
                  }`}
                >
                  {alert.member_name}
                </button>
              );
            })}
          </div>

          <HouseholdShield memberAlerts={visibleMemberAlerts} />
        </div>
      )}

      <QuickVerdictCard
        locationKey={
          activeTarget.kind === 'live'
            ? `live:${activeTarget.lat},${activeTarget.lon}`
            : activeTarget.kind === 'saved_place'
              ? `place:${activeTarget.place.id}`
              : `explore:${activeTarget.city}`
        }
        city={
          activeTarget.kind === 'explore' ? activeTarget.city : undefined
        }
        lat={
          activeTarget.kind === 'live'
            ? activeTarget.lat
            : activeTarget.kind === 'saved_place'
              ? activeTarget.place.lat
              : activeTarget.lat ?? conditions.location.lat
        }
        lon={
          activeTarget.kind === 'live'
            ? activeTarget.lon
            : activeTarget.kind === 'saved_place'
              ? activeTarget.place.lon
              : activeTarget.lon ?? conditions.location.lon
        }
        getAuthHeaders={getAuthHeaders}
      />

      {/* Collapsible Full Pollutant Breakdown */}
      <div className="space-y-3">
        <button
          type="button"
          aria-expanded={showMetricDetails}
          onClick={() => setShowMetricDetails((prev) => !prev)}
          className="surface-card flex min-h-[48px] w-full items-center justify-between rounded-2xl border border-line bg-card px-5 py-3 text-xs font-semibold text-ink transition hover:border-accent/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          <span className="inline-flex items-center gap-2">
            <Info aria-hidden="true" className="h-4 w-4 text-accent-text" />
            <span>What these numbers mean</span>
          </span>
          {showMetricDetails ? (
            <ChevronUp aria-hidden="true" className="h-4 w-4 text-ink-muted" />
          ) : (
            <ChevronDown aria-hidden="true" className="h-4 w-4 text-ink-muted" />
          )}
        </button>

        {showMetricDetails && (
          <section
            aria-labelledby="plain-metrics-heading"
            className="surface-card rounded-3xl border border-line bg-card p-5 sm:p-6"
          >
            <div>
              <h3
                id="plain-metrics-heading"
                className="font-display text-base font-semibold text-ink"
              >
                What these numbers mean
              </h3>
              <p className="mt-0.5 text-xs text-ink-muted">
                Plain-English breakdown of each pollutant and weather signal right now
              </p>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {plainMetrics.metrics.map((item) => (
                <div
                  key={item.key}
                  className="rounded-2xl border border-line bg-elevated/60 p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-ink">
                        {item.label}
                      </p>
                      <p className="tabular-nums mt-0.5 font-mono text-xs text-ink-muted">
                        {item.rawValue}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${getMetricToneBadgeClass(item.levelTone)}`}
                    >
                      {item.level}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-ink-muted">
                    {item.impact}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      <button
        type="button"
        onClick={onOpenDayPlan}
        className="surface-card flex min-h-[56px] w-full items-center justify-between gap-4 rounded-3xl border border-line bg-card px-5 py-4 text-left transition hover:border-accent/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent sm:px-6"
      >
        <div>
          <p className="font-display text-sm font-semibold text-ink">
            View full Day Plan
          </p>
          <p className="mt-0.5 text-xs text-ink-muted">
            24-hour PM2.5 outlook, time-slotted checklist, and indoor defense
          </p>
        </div>
        <ArrowRight
          aria-hidden="true"
          className="h-4 w-4 shrink-0 text-accent-text"
        />
      </button>
    </div>
  );
}
