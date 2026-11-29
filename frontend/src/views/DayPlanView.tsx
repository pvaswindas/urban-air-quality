import {
  BookmarkCheck,
  Building2,
  CalendarClock,
  Clock,
  Minus,
  Sparkles,
  TrainFront,
  Trash2,
  TrendingDown,
  TrendingUp,
  User,
  Users,
  Wind,
} from 'lucide-react';
import { ForecastStrip } from '../components/ForecastStrip';
import { RoutinePanel } from '../components/RoutinePanel';
import { HouseholdShield } from '../components/SafetyCards';
import { UserRoutinesEditor } from '../components/UserRoutinesEditor';
import type {
  ConditionsResponse,
  HouseholdMember,
  LifestyleActivity,
  PlanDayType,
  PlanResponse,
  ProactiveCategoryType,
  SavedAssistantPlan,
  TomorrowOutlook,
} from '../types/conditions';
import type { UserProfile } from '../types/profile';

interface DayPlanViewProps {
  headingText: string;
  conditions: ConditionsResponse;
  plan: PlanResponse;
  profile: UserProfile;
  isSoloMode: boolean;
  dayType: PlanDayType;
  isLoading: boolean;
  selectedMemberFilter: string | null;
  savedPlans: SavedAssistantPlan[];
  routines: LifestyleActivity[];
  householdMembers: HouseholdMember[];
  onChangeDayType: (dayType: PlanDayType) => void;
  onSelectMemberFilter: (memberName: string | null) => void;
  onUpdateRoutines: (nextRoutines: LifestyleActivity[]) => void;
  onGoToHousehold: () => void;
  onOpenAssistant: (initialPrompt?: string) => void;
  onDeleteSavedPlan: (planId: string) => void;
}

function getOutlookTrendMeta(comparison: TomorrowOutlook['comparison']): {
  label: string;
  badgeClass: string;
  Icon: typeof TrendingDown;
} {
  switch (comparison) {
    case 'better':
      return {
        label: 'Cleaner tomorrow',
        badgeClass: 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200',
        Icon: TrendingDown,
      };
    case 'worse':
      return {
        label: 'More polluted tomorrow',
        badgeClass: 'border-rose-400/35 bg-rose-500/15 text-rose-200',
        Icon: TrendingUp,
      };
    default:
      return {
        label: 'Similar tomorrow',
        badgeClass: 'border-amber-400/35 bg-amber-500/15 text-amber-200',
        Icon: Minus,
      };
  }
}

function getInsightIcon(category: ProactiveCategoryType): typeof Sparkles {
  switch (category) {
    case 'tomorrow_heads_up':
      return CalendarClock;
    case 'home_gear':
      return Wind;
    case 'place_environment':
      return Building2;
    case 'commute':
      return TrainFront;
  }
}

/**
 * Focused "Day Plan" view containing the Weekday/Weekend toggle, Today vs. Tomorrow
 * outlook card, Smart Suggestions, 24-hour PM2.5 outlook, member filter strip, and
 * interactive routine checklist.
 */
export function DayPlanView({
  headingText,
  conditions,
  plan,
  profile,
  isSoloMode,
  dayType,
  isLoading,
  selectedMemberFilter,
  savedPlans,
  routines,
  householdMembers,
  onChangeDayType,
  onSelectMemberFilter,
  onUpdateRoutines,
  onGoToHousehold,
  onOpenAssistant,
  onDeleteSavedPlan,
}: DayPlanViewProps): JSX.Element {
  const memberAlerts = plan.member_alerts ?? [];
  const filteredAlerts =
    selectedMemberFilter === null
      ? memberAlerts
      : memberAlerts.filter((m) => m.member_name === selectedMemberFilter);

  const outlook = conditions.tomorrow_outlook ?? null;
  const insights = plan.proactive_insights ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <CalendarClock
              aria-hidden="true"
              className="h-4 w-4 text-teal-300"
            />
            <h2 className="text-xl font-bold tracking-tight text-white">
              Day Plan
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            24-hour outlook and safe routine for {headingText}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Schedule day type"
            className="inline-flex rounded-xl border border-white/[0.08] bg-white/[0.04] p-0.5"
          >
            {(['weekday', 'weekend'] as const).map((mode) => {
              const active = dayType === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  disabled={isLoading}
                  aria-pressed={active}
                  onClick={() => onChangeDayType(mode)}
                  className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-semibold capitalize transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 ${
                    active
                      ? 'bg-teal-400 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {mode === 'weekday' ? 'Weekday' : 'Weekend'}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => onOpenAssistant('Help me adjust today or tomorrow plan')}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-teal-400/30 bg-teal-500/10 px-3 py-1.5 text-xs font-medium text-teal-200 transition hover:bg-teal-500/20"
          >
            <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
            <span>Ask to adjust plan</span>
          </button>

          <button
            type="button"
            onClick={onGoToHousehold}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-white/25 hover:bg-white/10"
          >
            <Users aria-hidden="true" className="h-3.5 w-3.5 text-teal-300" />
            <span>{isSoloMode ? 'Edit my setup' : 'Edit household'}</span>
          </button>
        </div>
      </div>

      {outlook !== null && (
        <section
          aria-labelledby="tomorrow-outlook-heading"
          className="surface-card rounded-3xl border border-white/[0.08] bg-slate-900/70 p-5 backdrop-blur-xl sm:p-6"
        >
          {(() => {
            const meta = getOutlookTrendMeta(outlook.comparison);
            const TrendIcon = meta.Icon;
            return (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3
                    id="tomorrow-outlook-heading"
                    className="text-base font-semibold text-white"
                  >
                    Today vs. Tomorrow
                  </h3>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${meta.badgeClass}`}
                  >
                    <TrendIcon aria-hidden="true" className="h-3.5 w-3.5" />
                    <span>{meta.label}</span>
                  </span>
                </div>

                <p className="text-sm leading-relaxed text-slate-200">
                  {outlook.summary}
                </p>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <div className="rounded-2xl border border-white/[0.08] bg-slate-950/55 px-3.5 py-2.5">
                    <p className="text-[11px] text-slate-400">
                      Tomorrow avg NAQI
                    </p>
                    <p className="tabular-nums mt-0.5 text-sm font-bold text-white">
                      {outlook.avg_naqi} (today {conditions.naqi.index})
                    </p>
                  </div>
                  <div className="rounded-2xl border border-white/[0.08] bg-slate-950/55 px-3.5 py-2.5">
                    <p className="text-[11px] text-slate-400">Tomorrow peak</p>
                    <p className="tabular-nums mt-0.5 text-sm font-bold text-white">
                      NAQI {outlook.peak_naqi} around {outlook.peak_time}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-white/[0.08] bg-slate-950/55 px-3.5 py-2.5">
                    <p className="text-[11px] text-slate-400">
                      Best outdoor window
                    </p>
                    <p className="tabular-nums mt-0.5 text-sm font-bold text-teal-300">
                      {outlook.best_window}
                    </p>
                  </div>
                </div>
              </div>
            );
          })()}
        </section>
      )}

      {insights.length > 0 && (
        <section
          aria-labelledby="smart-suggestions-heading"
          className="surface-card rounded-3xl border border-white/[0.08] bg-slate-900/70 p-5 backdrop-blur-xl sm:p-6"
        >
          <div className="flex items-center gap-2">
            <Sparkles aria-hidden="true" className="h-4 w-4 text-teal-300" />
            <h3
              id="smart-suggestions-heading"
              className="text-base font-semibold text-white"
            >
              Smart Suggestions
            </h3>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
            {insights.map((ins) => {
              const Icon = getInsightIcon(ins.category);
              return (
                <div
                  key={`${ins.category}-${ins.title}`}
                  className="rounded-2xl border border-white/[0.08] bg-slate-950/55 p-4"
                >
                  <div className="flex items-center gap-2">
                    <Icon
                      aria-hidden="true"
                      className="h-4 w-4 shrink-0 text-teal-300"
                    />
                    <p className="text-sm font-semibold text-white">
                      {ins.title}
                    </p>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                    {ins.detail}
                  </p>
                  <p className="mt-2 text-xs text-teal-300/90">
                    <strong className="font-semibold">Direct impact:</strong>{' '}
                    {ins.direct_impact}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {!isSoloMode && memberAlerts.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-400">
              Member focus:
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
              All household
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

          <HouseholdShield memberAlerts={filteredAlerts} />
        </div>
      )}

      <ForecastStrip hourlyWindow={conditions.hourly_window} />

      {savedPlans.length > 0 && (
        <section
          aria-labelledby="saved-assistant-plans-heading"
          className="surface-card rounded-3xl border border-teal-400/20 bg-slate-900/75 p-5 backdrop-blur-xl sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BookmarkCheck
                aria-hidden="true"
                className="h-4 w-4 text-teal-300"
              />
              <h3
                id="saved-assistant-plans-heading"
                className="text-base font-semibold text-white"
              >
                Saved from Assistant
              </h3>
            </div>
            <span className="text-xs text-slate-400">
              {savedPlans.length} {savedPlans.length === 1 ? 'adjustment' : 'adjustments'}
            </span>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
            {savedPlans.map((saved, index) => {
              const planId = saved.id ?? '';
              return (
                <article
                  key={planId || `${saved.title}-${index}`}
                  className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-slate-950/60 p-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center rounded-full border border-teal-400/30 bg-teal-500/15 px-2.5 py-0.5 text-xs font-medium text-teal-200">
                          {saved.day_scope === 'tomorrow' ? 'Tomorrow' : 'Today'}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs text-slate-300">
                          <Clock aria-hidden="true" className="h-3.5 w-3.5 text-teal-300" />
                          {saved.time_window}
                        </span>
                        {saved.member_name && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-xs text-slate-200">
                            <User aria-hidden="true" className="h-3 w-3 text-teal-300" />
                            {saved.member_name}
                          </span>
                        )}
                      </div>

                      {planId !== '' && (
                        <button
                          type="button"
                          onClick={() => onDeleteSavedPlan(planId)}
                          aria-label={`Remove ${saved.title}`}
                          className="inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-400 transition hover:border-rose-400/35 hover:bg-rose-500/10 hover:text-rose-200"
                        >
                          <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <h4 className="text-sm font-semibold text-white">
                      {saved.title}
                    </h4>
                    <p className="text-xs leading-relaxed text-slate-200">
                      {saved.action}
                    </p>

                    {saved.trade_off && (
                      <div className="rounded-xl border border-amber-400/20 bg-amber-500/[0.06] px-3 py-2 text-xs text-amber-100/90">
                        <span className="font-semibold text-amber-200">
                          Practical trade-off:{' '}
                        </span>
                        {saved.trade_off}
                      </div>
                    )}

                    <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-xs text-slate-300">
                      <span className="font-semibold text-slate-100">
                        Direct health impact:{' '}
                      </span>
                      {saved.direct_impact}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <UserRoutinesEditor
        routines={routines}
        members={householdMembers}
        isLoading={isLoading}
        onChange={onUpdateRoutines}
      />

      <RoutinePanel
        plan={plan}
        displayName={profile.displayName}
        selectedMemberFilter={selectedMemberFilter}
        hasCustomRoutines={routines.length > 0}
      />
    </div>
  );
}
