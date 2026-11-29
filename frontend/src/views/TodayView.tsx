import { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Droplets,
  Glasses,
  Info,
  Shield,
  ShieldCheck,
  Shirt,
  Umbrella,
} from 'lucide-react';
import {
  buildCarryChecklist,
  buildPlainMetrics,
  type CarryIconKey,
  formatPollutantLabel,
  type MetricLevelTone,
} from '../lib/plainMetrics';
import { format12HourRange } from '../lib/time';
import type {
  ConditionsResponse,
  PlanResponse,
  SavedPlace,
  TimelineResponse,
  UserSetup,
} from '../types/conditions';
import type { LocationTarget, UserProfile } from '../types/profile';
import { AtmosphereCanvas } from '../components/AtmosphereCanvas';
import { AssistantBar } from '../components/AssistantBar';
import { QuickVerdictCard } from '../components/QuickVerdictCard';
import {
  ColdCoBanner,
  HouseholdShield,
  VerdictCard,
} from '../components/SafetyCards';

interface TodayViewProps {
  activeTarget: LocationTarget;
  profile: UserProfile;
  accountSetup: UserSetup | null;
  conditions: ConditionsResponse;
  plan: PlanResponse;
  timeline: TimelineResponse | null;
  homePlace: SavedPlace | null;
  headingText: string;
  isSoloMode: boolean;
  selectedMemberFilter: string | null;
  onSelectMemberFilter: (memberName: string | null) => void;
  onReturnFromExplore: () => void;
  onOpenDayPlan: () => void;
  onOpenAssistant: (initialPrompt?: string) => void;
  getAuthHeaders: () => Promise<Record<string, string>>;
}

function CarryIcon({ icon }: { icon: CarryIconKey }): JSX.Element {
  const cls = 'h-3.5 w-3.5 shrink-0 text-teal-300';
  switch (icon) {
    case 'mask':
      return <ShieldCheck aria-hidden="true" className={cls} />;
    case 'glasses':
      return <Glasses aria-hidden="true" className={cls} />;
    case 'umbrella':
      return <Umbrella aria-hidden="true" className={cls} />;
    case 'jacket':
    case 'shirt':
      return <Shirt aria-hidden="true" className={cls} />;
    case 'bottle':
      return <Droplets aria-hidden="true" className={cls} />;
    case 'check':
      return <CheckCircle2 aria-hidden="true" className={cls} />;
  }
}

function getNaqiBadgeClass(category: string): string {
  switch (category) {
    case 'Good':
      return 'border-emerald-400/40 bg-emerald-500/20 text-emerald-200';
    case 'Satisfactory':
      return 'border-lime-400/40 bg-lime-500/20 text-lime-200';
    case 'Moderately Polluted':
      return 'border-amber-400/40 bg-amber-500/20 text-amber-200';
    case 'Poor':
      return 'border-orange-400/40 bg-orange-500/20 text-orange-200';
    case 'Very Poor':
      return 'border-rose-400/40 bg-rose-500/20 text-rose-200';
    default:
      return 'border-red-500/60 bg-red-600/25 text-red-100';
  }
}

function getMetricToneBadgeClass(tone: MetricLevelTone): string {
  switch (tone) {
    case 'good':
      return 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200';
    case 'moderate':
      return 'border-amber-400/35 bg-amber-500/15 text-amber-200';
    case 'high':
      return 'border-orange-400/40 bg-orange-500/15 text-orange-200';
    case 'severe':
      return 'border-rose-400/40 bg-rose-500/20 text-rose-200';
    default:
      return 'border-white/15 bg-white/5 text-slate-300';
  }
}

function getSensorProvenanceLabel(conditions: ConditionsResponse): string {
  if (!conditions.is_fallback) {
    const dist = conditions.location.sensor_distance_km;
    return dist !== null
      ? `Live local sensor · ${dist} km away`
      : 'Live local sensor';
  }
  return 'Regional forecast';
}

function getSoloProtectionLabel(
  maskTier: ConditionsResponse['safety']['mask_tier'],
): string {
  switch (maskTier) {
    case 'none':
      return 'No mask needed';
    case 'optional_sensitive':
      return 'N95 optional if sensitive';
    case 'n95_recommended':
      return 'N95 recommended outdoors';
    case 'n95_mandatory':
      return 'N95 mandatory outdoors';
  }
}

/**
 * Focused "Today" view showing current conditions, plain-English metric
 * translations, 1-tap quick verdicts, and adaptive solo/household next steps.
 */
export function TodayView({
  activeTarget,
  profile,
  accountSetup,
  conditions,
  plan,
  timeline,
  homePlace,
  headingText,
  isSoloMode,
  selectedMemberFilter,
  onSelectMemberFilter,
  onReturnFromExplore,
  onOpenDayPlan,
  onOpenAssistant,
  getAuthHeaders,
}: TodayViewProps): JSX.Element {
  const [showMetricDetails, setShowMetricDetails] = useState<boolean>(false);

  const plainMetrics = buildPlainMetrics(conditions);
  const carryItems = buildCarryChecklist(conditions, accountSetup);
  const primaryMemberName =
    accountSetup?.members.find(
      (m) => m.relationship !== 'self' && m.name.trim() !== '',
    )?.name.trim() ?? null;
  const memberAlerts = plan.member_alerts ?? [];
  const visibleMemberAlerts =
    selectedMemberFilter === null
      ? memberAlerts
      : memberAlerts.filter((m) => m.member_name === selectedMemberFilter);

  const nextBlock = plan.routine_blocks[0] ?? null;
  const bestWindow = conditions.hourly_window.best_outdoor_window;

  const showExploreBanner =
    activeTarget.kind === 'explore' &&
    (homePlace !== null ||
      (profile.homeCity.trim() !== '' &&
        activeTarget.city.toLowerCase() !== profile.homeCity.toLowerCase()));

  return (
    <div className="min-w-0 space-y-4 sm:space-y-6">
      {activeTarget.kind === 'live' &&
        timeline?.travel_alert?.away_from_home === true && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-400/25 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-100">
            <span>{timeline.travel_alert.summary}</span>
            <span className="tabular-nums font-semibold text-amber-200">
              Here: NAQI {timeline.travel_alert.current_naqi} ·{' '}
              {timeline.travel_alert.home_label}: NAQI{' '}
              {timeline.travel_alert.home_naqi}
            </span>
          </div>
        )}

      {showExploreBanner && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-teal-400/20 bg-teal-500/10 px-4 py-2.5 text-xs text-teal-100">
          <span>
            Exploring <strong>{activeTarget.label}</strong>
          </span>
          <button
            type="button"
            onClick={onReturnFromExplore}
            className="font-semibold text-teal-300 underline-offset-2 hover:underline"
          >
            {homePlace !== null
              ? `Return to ${homePlace.label}`
              : 'Return to Live Location'}
          </button>
        </div>
      )}

      <AssistantBar
        isSoloMode={isSoloMode}
        locationName={conditions.location.name}
        primaryMemberName={primaryMemberName}
        onOpenAssistant={onOpenAssistant}
      />

      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-12">
        <section
          aria-labelledby="hero-naqi-heading"
          className="surface-card relative overflow-hidden rounded-3xl border border-white/[0.08] bg-slate-900/70 p-4 backdrop-blur-xl sm:min-h-[260px] sm:p-6 lg:col-span-5"
        >
          <AtmosphereCanvas
            naqiIndex={conditions.naqi.index}
            windKph={conditions.weather.wind_kph}
            coldAlert={conditions.safety.cold_alert}
          />

          <div className="relative z-10 flex h-full flex-col justify-between gap-3 sm:gap-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2
                  id="hero-naqi-heading"
                  className="text-lg font-bold text-white sm:text-xl"
                >
                  {headingText}
                </h2>
                <p className="mt-0.5 text-xs text-slate-300">
                  Dominant:{' '}
                  <span className="font-mono text-white">
                    {formatPollutantLabel(conditions.naqi.dominant_pollutant)}
                  </span>
                </p>
              </div>

              <span
                className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                  conditions.is_fallback
                    ? 'border-amber-400/30 bg-amber-500/15 text-amber-200'
                    : 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200'
                }`}
              >
                {getSensorProvenanceLabel(conditions)}
              </span>
            </div>

            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-slate-300">
                CPCB NAQI
              </p>
              <div className="mt-1 flex flex-wrap items-baseline gap-3">
                <span className="tabular-nums text-5xl font-extrabold tracking-tight text-white sm:text-6xl">
                  {conditions.naqi.index}
                </span>
                <span
                  className={`rounded-full border px-3 py-1 text-xs font-bold ${getNaqiBadgeClass(conditions.naqi.category)}`}
                >
                  {conditions.naqi.category}
                </span>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-slate-200">
                {plainMetrics.livedSummary}
              </p>
            </div>

            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/[0.08] bg-slate-950/60 px-3.5 py-2 text-xs">
                <span className="tabular-nums font-semibold text-teal-300">
                  {conditions.naqi.who_pm25_multiple !== null
                    ? `${conditions.naqi.who_pm25_multiple}× WHO 2021`
                    : 'WHO ratio N/A'}
                </span>
                <span className="tabular-nums text-slate-300">
                  PM2.5:{' '}
                  {conditions.pollutants.pm2_5 !== null
                    ? `${conditions.pollutants.pm2_5} µg/m³`
                    : 'N/A'}
                </span>
              </div>

              <div
                aria-label="Before you step out"
                className="rounded-2xl border border-white/[0.08] bg-slate-950/60 px-3.5 py-2.5"
              >
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Before you step out
                </p>
                <div className="mt-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap">
                  {carryItems.map((item) => (
                    <span
                      key={item.id}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-teal-400/25 bg-teal-500/10 px-2.5 py-1 text-xs font-medium text-teal-100"
                    >
                      <CarryIcon icon={item.icon} />
                      <span>{item.label}</span>
                    </span>
                  ))}
                </div>
              </div>

              <button
                type="button"
                aria-expanded={showMetricDetails}
                onClick={() => setShowMetricDetails((prev) => !prev)}
                className="flex min-h-[40px] w-full items-center justify-between rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-teal-400/40 hover:bg-white/[0.08] focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
              >
                <span className="inline-flex items-center gap-2">
                  <Info aria-hidden="true" className="h-3.5 w-3.5 text-teal-300" />
                  <span>What these numbers mean</span>
                </span>
                {showMetricDetails ? (
                  <ChevronUp aria-hidden="true" className="h-4 w-4 text-slate-400" />
                ) : (
                  <ChevronDown aria-hidden="true" className="h-4 w-4 text-slate-400" />
                )}
              </button>
            </div>
          </div>
        </section>

        <div className="lg:col-span-7">
          <VerdictCard
            naqi={conditions.naqi}
            safety={conditions.safety}
            weather={conditions.weather}
          />
        </div>
      </div>

      {showMetricDetails && (
        <section
          aria-labelledby="plain-metrics-heading"
          className="surface-card rounded-3xl border border-white/[0.08] bg-slate-900/70 p-5 backdrop-blur-xl sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3
                id="plain-metrics-heading"
                className="text-base font-semibold text-white"
              >
                What these numbers mean
              </h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Plain-English breakdown of each pollutant and weather signal right now
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {plainMetrics.metrics.map((item) => (
              <div
                key={item.key}
                className="rounded-2xl border border-white/[0.08] bg-slate-950/60 p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white">
                      {item.label}
                    </p>
                    <p className="tabular-nums mt-0.5 text-xs font-mono text-slate-300">
                      {item.rawValue}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${getMetricToneBadgeClass(item.levelTone)}`}
                  >
                    {item.level}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-300">
                  {item.impact}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      <ColdCoBanner
        safety={conditions.safety}
        weather={conditions.weather}
      />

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

      {!isSoloMode && memberAlerts.length > 0 ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-400">
              Filter by person:
            </span>
            <button
              type="button"
              onClick={() => onSelectMemberFilter(null)}
              aria-pressed={selectedMemberFilter === null}
              className={`min-h-[34px] rounded-full border px-3 py-1 text-xs font-medium transition ${
                selectedMemberFilter === null
                  ? 'border-teal-400 bg-teal-400/20 text-teal-200'
                  : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-white/25'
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
                      ? 'border-teal-400 bg-teal-400/20 text-teal-200'
                      : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-white/25'
                  }`}
                >
                  {alert.member_name}
                </button>
              );
            })}
          </div>

          <HouseholdShield memberAlerts={visibleMemberAlerts} />
        </div>
      ) : (
        <section
          aria-labelledby="solo-next-move-heading"
          className="surface-card rounded-3xl border border-white/[0.08] bg-slate-900/70 p-5 backdrop-blur-xl sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Shield aria-hidden="true" className="h-4 w-4 text-teal-300" />
              <h2
                id="solo-next-move-heading"
                className="text-base font-semibold text-white"
              >
                Your next move
              </h2>
            </div>
            <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-medium text-teal-200">
              Your protection: {getSoloProtectionLabel(conditions.safety.mask_tier)}
            </span>
          </div>

          {nextBlock !== null ? (
            <div className="mt-3 rounded-2xl border border-white/[0.08] bg-slate-950/55 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold text-teal-300">
                  {nextBlock.time_label}
                </span>
                {bestWindow !== null && (
                  <span className="tabular-nums text-xs text-slate-400">
                    Best outdoor window:{' '}
                    <strong className="font-medium text-slate-200">
                      {format12HourRange(
                        bestWindow.start_time,
                        bestWindow.end_time,
                      )}
                    </strong>
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-sm font-semibold text-white">
                {nextBlock.activity}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">
                {nextBlock.action}
              </p>
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-300">{plan.summary}</p>
          )}
        </section>
      )}

      <button
        type="button"
        onClick={onOpenDayPlan}
        className="surface-card flex min-h-[56px] w-full items-center justify-between gap-4 rounded-3xl border border-white/[0.08] bg-slate-900/70 px-5 py-4 text-left backdrop-blur-xl transition hover:border-teal-400/35 hover:bg-slate-900/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 sm:px-6"
      >
        <div>
          <p className="text-sm font-semibold text-white">View full Day Plan</p>
          <p className="mt-0.5 text-xs text-slate-400">
            24-hour PM2.5 outlook, time-slotted checklist, and indoor defense
          </p>
        </div>
        <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-teal-300" />
      </button>
    </div>
  );
}
