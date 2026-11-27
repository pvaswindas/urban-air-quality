import { CalendarClock, Users } from 'lucide-react';
import { ForecastStrip } from '../components/ForecastStrip';
import { RoutinePanel } from '../components/RoutinePanel';
import { HouseholdShield } from '../components/SafetyCards';
import type { ConditionsResponse, PlanResponse } from '../types/conditions';
import type { UserProfile } from '../types/profile';

interface DayPlanViewProps {
  headingText: string;
  conditions: ConditionsResponse;
  plan: PlanResponse;
  profile: UserProfile;
  isSoloMode: boolean;
  selectedMemberFilter: string | null;
  onSelectMemberFilter: (memberName: string | null) => void;
  onGoToHousehold: () => void;
}

/**
 * Focused "Day Plan" view containing the 24-hour PM2.5 outlook, member filter
 * strip for households, interactive routine checklist, indoor defense, and myth-busters.
 */
export function DayPlanView({
  headingText,
  conditions,
  plan,
  profile,
  isSoloMode,
  selectedMemberFilter,
  onSelectMemberFilter,
  onGoToHousehold,
}: DayPlanViewProps): JSX.Element {
  const memberAlerts = plan.member_alerts ?? [];
  const filteredAlerts =
    selectedMemberFilter === null
      ? memberAlerts
      : memberAlerts.filter((m) => m.member_name === selectedMemberFilter);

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

        <button
          type="button"
          onClick={onGoToHousehold}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-white/25 hover:bg-white/10"
        >
          <Users aria-hidden="true" className="h-3.5 w-3.5 text-teal-300" />
          <span>{isSoloMode ? 'Edit my setup' : 'Edit household'}</span>
        </button>
      </div>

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

      <RoutinePanel plan={plan} displayName={profile.displayName} />
    </div>
  );
}
