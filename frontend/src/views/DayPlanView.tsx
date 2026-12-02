import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  BookmarkCheck,
  Building2,
  CalendarClock,
  Clock,
  Home,
  Minus,
  Pencil,
  Plus,
  ShieldCheck,
  Sparkles,
  TrainFront,
  Trash2,
  TrendingDown,
  TrendingUp,
  Users,
  Wind,
  X,
} from 'lucide-react';
import { ForecastStrip } from '../components/ForecastStrip';
import { RoutinePanel } from '../components/RoutinePanel';
import { HouseholdShield } from '../components/SafetyCards';
import { format12HourRange, format12HourTime } from '../lib/time';
import {
  buildHouseholdContextPill,
  computePm25Naqi,
  extractHour24,
} from '../lib/todayBriefing';
import type {
  ConditionsResponse,
  HouseholdMember,
  LifestyleActivity,
  PlanDayType,
  PlanResponse,
  ProactiveCategoryType,
  RoutineDayType,
  SavedAssistantPlan,
  TomorrowOutlook,
  UserSetup,
} from '../types/conditions';
import type { UserProfile } from '../types/profile';

interface DayPlanViewProps {
  headingText: string;
  conditions: ConditionsResponse;
  plan: PlanResponse;
  profile: UserProfile;
  accountSetup: UserSetup | null;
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

const COMMON_HABIT_PRESETS: ReadonlyArray<{
  name: string;
  preferred_time: string;
  end_time: string;
  duration_min: number;
  intensity: 'low' | 'moderate' | 'high';
  outdoor: boolean;
}> = [
  {
    name: 'Morning Walk',
    preferred_time: '06:30',
    end_time: '07:15',
    duration_min: 45,
    intensity: 'moderate',
    outdoor: true,
  },
  {
    name: 'Office Commute',
    preferred_time: '09:00',
    end_time: '10:00',
    duration_min: 60,
    intensity: 'low',
    outdoor: true,
  },
  {
    name: 'Kids Outdoor Play',
    preferred_time: '16:30',
    end_time: '17:30',
    duration_min: 60,
    intensity: 'moderate',
    outdoor: true,
  },
  {
    name: 'Dog Walk',
    preferred_time: '07:30',
    end_time: '08:00',
    duration_min: 30,
    intensity: 'low',
    outdoor: true,
  },
  {
    name: 'Evening Walk',
    preferred_time: '18:00',
    end_time: '18:45',
    duration_min: 45,
    intensity: 'moderate',
    outdoor: true,
  },
];

function computeDurationMinutes(
  startHhmm: string,
  endHhmm: string,
  fallback = 45,
): number {
  const startMatch = /^(\d{2}):(\d{2})$/.exec(startHhmm.trim());
  const endMatch = /^(\d{2}):(\d{2})$/.exec(endHhmm.trim());
  if (startMatch === null || endMatch === null) {
    return fallback;
  }
  const startMins = Number(startMatch[1]) * 60 + Number(startMatch[2]);
  const endMins = Number(endMatch[1]) * 60 + Number(endMatch[2]);
  const diff = endMins - startMins;
  if (diff < 5 || diff > 480) {
    return fallback;
  }
  return diff;
}

function isWakingHhmm(hhmm: string): boolean {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (match === null) {
    return false;
  }
  const mins = Number(match[1]) * 60 + Number(match[2]);
  return mins >= 5 * 60 && mins <= 21 * 60;
}

function formatRoutineWindow(item: LifestyleActivity): string {
  if (
    item.end_time !== undefined &&
    item.end_time !== null &&
    item.end_time.trim() !== '' &&
    item.end_time.trim() !== item.preferred_time.trim()
  ) {
    return format12HourRange(item.preferred_time, item.end_time);
  }
  return format12HourTime(item.preferred_time);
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
        badgeClass: 'status-badge-good',
        Icon: TrendingDown,
      };
    case 'worse':
      return {
        label: 'More polluted tomorrow',
        badgeClass: 'status-badge-verypoor',
        Icon: TrendingUp,
      };
    default:
      return {
        label: 'Similar tomorrow',
        badgeClass: 'status-badge-moderate',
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

function getWakingSafeWindows(conditions: ConditionsResponse): {
  outdoorRange: string;
  outdoorNaqi: number;
  ventRange: string;
  bestStartHour: number;
} {
  const best = conditions.hourly_window.best_outdoor_window;
  if (best !== null) {
    const startHr = extractHour24(best.start_time);
    const endHr = extractHour24(best.end_time);
    if (
      startHr !== null &&
      endHr !== null &&
      startHr >= 5 &&
      startHr <= 21 &&
      endHr >= 5 &&
      endHr <= 21
    ) {
      const range = format12HourRange(best.start_time, best.end_time);
      return {
        outdoorRange: range,
        outdoorNaqi: computePm25Naqi(best.avg_pm25),
        ventRange: format12HourTime(best.start_time),
        bestStartHour: startHr,
      };
    }
  }

  const wakingPoints = conditions.hourly_window.hourly_pm25_24h.filter((pt) => {
    const hr = extractHour24(pt.time);
    return hr !== null && hr >= 5 && hr <= 21;
  });
  if (wakingPoints.length > 0) {
    const cleanest = wakingPoints.reduce((min, cur) =>
      cur.pm2_5 < min.pm2_5 ? cur : min,
    );
    const cleanestHr = extractHour24(cleanest.time) ?? 15;
    const endHr = Math.min(21, cleanestHr + 1);
    const startStr = `${String(cleanestHr).padStart(2, '0')}:00`;
    const endStr = `${String(endHr).padStart(2, '0')}:00`;
    return {
      outdoorRange: format12HourRange(startStr, endStr),
      outdoorNaqi: computePm25Naqi(cleanest.pm2_5),
      ventRange: format12HourTime(startStr),
      bestStartHour: cleanestHr,
    };
  }

  return {
    outdoorRange: '3:00 PM – 4:30 PM',
    outdoorNaqi: conditions.naqi.index,
    ventRange: '3:00 PM',
    bestStartHour: 15,
  };
}

/**
 * Day Plan view showing Today's Safe Windows (mobile 2-card strip, desktop sticky rail),
 * interactive daily routines with quick-add habit presets and modal editor,
 * Today vs. Tomorrow comparison, Saved from Assistant adjustments, and ForecastStrip.
 */
export function DayPlanView({
  headingText,
  conditions,
  plan,
  profile,
  accountSetup,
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
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState<string>('');
  const [startTime, setStartTime] = useState<string>('07:00');
  const [endTime, setEndTime] = useState<string>('08:00');
  const [isOutdoor, setIsOutdoor] = useState<boolean>(true);
  const [routineDayType, setRoutineDayType] = useState<RoutineDayType>('daily');
  const [memberName, setMemberName] = useState<string>('');
  const [formError, setFormError] = useState<string>('');

  useEffect(() => {
    if (!isModalOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setIsModalOpen(false);
        setEditingId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen]);

  const safeWindows = useMemo(
    () => getWakingSafeWindows(conditions),
    [conditions],
  );
  const windKph = Math.round(conditions.weather.wind_kph ?? 0);
  const householdSummary = useMemo(
    () => buildHouseholdContextPill(accountSetup, profile),
    [accountSetup, profile],
  );

  const memberAlerts = plan.member_alerts ?? [];
  const filteredAlerts =
    selectedMemberFilter === null
      ? memberAlerts
      : memberAlerts.filter((m) => m.member_name === selectedMemberFilter);

  const outlook = conditions.tomorrow_outlook ?? null;
  const insights = plan.proactive_insights ?? [];

  const openNewRoutineModal = (): void => {
    setEditingId(null);
    setNameInput('');
    setStartTime('07:00');
    setEndTime('08:00');
    setIsOutdoor(true);
    setRoutineDayType('daily');
    setMemberName('');
    setFormError('');
    setIsModalOpen(true);
  };

  const openEditRoutineModal = (item: LifestyleActivity): void => {
    setEditingId(item.id ?? item.name);
    setNameInput(item.name);
    setStartTime(item.preferred_time);
    setEndTime(
      item.end_time !== undefined && item.end_time !== null && item.end_time !== ''
        ? item.end_time
        : item.preferred_time,
    );
    setIsOutdoor(item.outdoor);
    setRoutineDayType(item.day_type ?? 'daily');
    setMemberName(item.member_name ?? '');
    setFormError('');
    setIsModalOpen(true);
  };

  const handleQuickAddHabit = (
    preset: (typeof COMMON_HABIT_PRESETS)[number],
  ): void => {
    const exists = routines.some(
      (r) => r.name.trim().toLowerCase() === preset.name.toLowerCase(),
    );
    if (exists || routines.length >= 8) {
      return;
    }
    const created: LifestyleActivity = {
      id: `routine-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: preset.name,
      preferred_time: preset.preferred_time,
      end_time: preset.end_time,
      duration_min: preset.duration_min,
      intensity: preset.intensity,
      outdoor: preset.outdoor,
      day_type: 'daily',
      member_name: null,
    };
    onUpdateRoutines([...routines, created]);
  };

  const handleRemoveRoutine = (item: LifestyleActivity): void => {
    const targetKey = item.id ?? item.name;
    onUpdateRoutines(routines.filter((r) => (r.id ?? r.name) !== targetKey));
  };

  const handleSaveRoutine = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const trimmed = nameInput.trim();
    if (trimmed === '') {
      setFormError('Enter a routine name.');
      return;
    }
    if (!isWakingHhmm(startTime) || !isWakingHhmm(endTime)) {
      setFormError('Routines must be scheduled between 5:00 AM and 9:00 PM.');
      return;
    }

    const durationMin = computeDurationMinutes(startTime, endTime, 45);
    if (editingId !== null) {
      const next = routines.map((item) => {
        const key = item.id ?? item.name;
        if (key !== editingId) {
          return item;
        }
        return {
          ...item,
          name: trimmed,
          preferred_time: startTime,
          end_time: endTime,
          duration_min: durationMin,
          outdoor: isOutdoor,
          day_type: routineDayType,
          member_name: memberName !== '' ? memberName : null,
        };
      });
      onUpdateRoutines(next);
    } else {
      const created: LifestyleActivity = {
        id: `routine-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: trimmed,
        preferred_time: startTime,
        end_time: endTime,
        duration_min: durationMin,
        intensity: isOutdoor ? 'moderate' : 'low',
        outdoor: isOutdoor,
        day_type: routineDayType,
        member_name: memberName !== '' ? memberName : null,
      };
      onUpdateRoutines([...routines, created]);
    }
    setIsModalOpen(false);
    setEditingId(null);
  };

  const evaluateRoutineCard = (
    item: LifestyleActivity,
  ): {
    statusLabel: string;
    badgeClass: string;
    reason: string;
    fallback: string;
  } => {
    const matchedBlock = plan.routine_blocks.find(
      (b) => b.activity.toLowerCase().includes(item.name.toLowerCase()),
    );
    if (!item.outdoor) {
      return {
        statusLabel: 'Safe Indoors',
        badgeClass: 'status-badge-good',
        reason:
          matchedBlock?.action ??
          'Scheduled indoors out of outdoor rush-hour smog.',
        fallback:
          matchedBlock?.trade_off ??
          'Keep windows shut during peak traffic and run a HEPA purifier if available.',
      };
    }

    const startHour = extractHour24(item.preferred_time) ?? 8;
    const isNearBest = Math.abs(startHour - safeWindows.bestStartHour) <= 1;
    const pointForHour = conditions.hourly_window.hourly_pm25_24h.find(
      (pt) => extractHour24(pt.time) === startHour,
    );
    const slotNaqi =
      pointForHour !== undefined
        ? computePm25Naqi(pointForHour.pm2_5)
        : conditions.naqi.index;

    if (slotNaqi <= 100 || isNearBest) {
      return {
        statusLabel: isNearBest ? 'Best Slot' : 'Safe',
        badgeClass: 'status-badge-good',
        reason:
          matchedBlock?.action ??
          `Aligned with ${headingText}'s cleaner afternoon mixing window (~NAQI ${slotNaqi}).`,
        fallback:
          matchedBlock?.trade_off ??
          'Carry water and prefer shaded neighborhood lanes over busy roads.',
      };
    }

    if (slotNaqi > 200) {
      return {
        statusLabel: `Shift to ${safeWindows.outdoorRange}`,
        badgeClass: 'status-badge-verypoor',
        reason:
          matchedBlock?.action ??
          `Particulate build-up reaches NAQI ~${slotNaqi} around ${format12HourTime(item.preferred_time)}.`,
        fallback:
          matchedBlock?.trade_off ??
          'Wear a fitted N95 mask, cut outdoor time in half, or switch indoors.',
      };
    }

    return {
      statusLabel: 'Wear N95',
      badgeClass: 'status-badge-moderate',
      reason:
        matchedBlock?.action ??
        `Moderate-to-poor haze (~NAQI ${slotNaqi}) expected at this hour.`,
      fallback:
        matchedBlock?.trade_off ??
        'Wear an N95 mask for sensitive household members or shift closer to afternoon.',
    };
  };

  return (
    <div className="space-y-6">
      {/* Purpose Header */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Day Plan
          </h1>
          <p className="max-w-2xl text-sm text-ink-muted">
            Add your daily habits. VayuSaathi checks today&apos;s air and tells
            you when to go, or how to stay safe if you can&apos;t shift.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="group"
            aria-label="Schedule day type"
            className="inline-flex rounded-xl border border-line bg-elevated p-0.5"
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
                  className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-semibold capitalize transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                    active
                      ? 'bg-accent text-accent-ink'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {mode === 'weekday' ? 'Weekday' : 'Weekend'}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={isLoading || routines.length >= 8}
            onClick={openNewRoutineModal}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink transition hover:opacity-90 disabled:opacity-45"
          >
            <Plus aria-hidden="true" className="h-3.5 w-3.5" />
            <span>+ Add Routine</span>
          </button>
        </div>
      </header>

      {/* Main 8 / 4 Split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Safe Windows Rail (Top bento on mobile, sticky right column on desktop) */}
        <aside className="order-1 space-y-4 lg:order-2 lg:col-span-4">
          <div className="space-y-4 lg:sticky lg:top-24">
            <section
              aria-labelledby="safe-windows-heading"
              className="rounded-3xl border border-line bg-card p-5"
            >
              <h2
                id="safe-windows-heading"
                className="font-display text-xs font-bold uppercase tracking-wider text-ink-muted"
              >
                Today&apos;s Safe Windows
              </h2>

              <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-1">
                <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5">
                  <p className="text-[11px] font-semibold text-emerald-500">
                    Cleanest Outdoor Window
                  </p>
                  <p className="mt-1 font-display text-base font-bold text-ink sm:text-lg">
                    {safeWindows.outdoorRange}
                  </p>
                  <p className="mt-1 text-[11px] text-ink-muted">
                    ~NAQI {safeWindows.outdoorNaqi} · {windKph} km/h wind
                  </p>
                </div>

                <div className="rounded-2xl border border-line bg-elevated/70 p-3.5">
                  <p className="text-[11px] font-semibold text-accent-text">
                    Indoor Ventilation Slot
                  </p>
                  <p className="mt-1 font-display text-base font-bold text-ink sm:text-lg">
                    {safeWindows.ventRange}
                  </p>
                  <p className="mt-1 text-[11px] text-ink-muted">
                    Open windows 20 mins max
                  </p>
                </div>
              </div>
            </section>

            {/* Desktop-only Household Tuning Active mini-card */}
            <section className="hidden rounded-3xl border border-line bg-card p-5 lg:block">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-accent-text" />
                <h2 className="font-display text-sm font-bold text-ink">
                  Household Tuning Active
                </h2>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                {householdSummary.label}
              </p>
              <button
                type="button"
                onClick={onGoToHousehold}
                className="mt-3 text-xs font-semibold text-accent-text hover:underline"
              >
                {isSoloMode ? 'Tune setup in Household →' : 'Adjust Household →'}
              </button>
            </section>
          </div>
        </aside>

        {/* Left Column: Your Daily Routines + Quick-Add + Saved Assistant Plans */}
        <div className="order-2 space-y-6 lg:order-1 lg:col-span-8">
          <section
            aria-labelledby="user-routines-heading"
            className="space-y-4 rounded-3xl border border-line bg-card p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2
                  id="user-routines-heading"
                  className="font-display text-lg font-bold text-ink"
                >
                  Your daily routines
                </h2>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Checked against today&apos;s waking-hour air quality in{' '}
                  {headingText}
                </p>
              </div>
              <span className="text-xs font-medium text-ink-muted">
                {routines.length}/8 habits
              </span>
            </div>

            {/* Quick-Add Common Habits Strip */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Quick-add common habits
              </p>
              <div className="flex flex-wrap gap-2">
                {COMMON_HABIT_PRESETS.map((preset) => {
                  const exists = routines.some(
                    (r) =>
                      r.name.trim().toLowerCase() === preset.name.toLowerCase(),
                  );
                  return (
                    <button
                      key={preset.name}
                      type="button"
                      disabled={isLoading || exists || routines.length >= 8}
                      onClick={() => handleQuickAddHabit(preset)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-line bg-elevated px-3 py-1 text-xs font-medium text-ink transition hover:border-accent/50 hover:text-accent-text disabled:cursor-default disabled:opacity-45"
                    >
                      <Plus aria-hidden="true" className="h-3 w-3 text-accent-text" />
                      <span>{preset.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Stacked Routine Cards */}
            {routines.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-line bg-elevated/40 p-5 text-center text-xs text-ink-muted">
                No habits added yet. Tap any quick habit above or{' '}
                <button
                  type="button"
                  onClick={openNewRoutineModal}
                  className="font-semibold text-accent-text underline"
                >
                  + Add Routine
                </button>{' '}
                to check when it&apos;s cleanest today.
              </div>
            ) : (
              <div className="space-y-3">
                {routines.map((item) => {
                  const key = item.id ?? `${item.name}-${item.preferred_time}`;
                  const evaluation = evaluateRoutineCard(item);
                  const timeRange = formatRoutineWindow(item);
                  return (
                    <article
                      key={key}
                      className="rounded-2xl border border-line bg-elevated/55 p-4 transition hover:border-ink-muted/40"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-display text-sm font-bold text-ink sm:text-base">
                              {item.name}
                            </h3>
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${evaluation.badgeClass}`}
                            >
                              {evaluation.statusLabel}
                            </span>
                            {item.member_name && (
                              <span className="rounded-full border border-accent/35 bg-accent/15 px-2 py-0.5 text-[11px] font-medium text-accent-text">
                                {item.member_name}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                            <span className="tabular-nums inline-flex items-center gap-1 font-medium text-ink">
                              <Clock className="h-3.5 w-3.5 text-accent-text" />
                              {timeRange}
                            </span>
                            <span>·</span>
                            <span>{item.outdoor ? 'Outdoor' : 'Indoor'}</span>
                            {item.day_type && item.day_type !== 'daily' && (
                              <>
                                <span>·</span>
                                <span className="capitalize">
                                  {item.day_type}
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenAssistant(
                                `Is ${item.name} (${timeRange}) safe today, and what precautions should I take?`,
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-xl border border-accent/40 bg-accent/15 px-2.5 py-1.5 text-xs font-semibold text-accent-text transition hover:bg-accent/25"
                          >
                            <Sparkles className="h-3 w-3" />
                            <span>Ask AI</span>
                          </button>
                          <button
                            type="button"
                            aria-label={`Edit ${item.name}`}
                            onClick={() => openEditRoutineModal(item)}
                            className="inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-xl border border-line bg-card text-ink-muted transition hover:text-ink"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove ${item.name}`}
                            onClick={() => handleRemoveRoutine(item)}
                            className="inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-xl border border-line bg-card text-ink-muted transition hover:border-rose-500/40 hover:text-rose-500"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <p className="mt-2.5 text-xs leading-relaxed text-ink">
                        {evaluation.reason}
                      </p>

                      <div className="mt-2.5 rounded-xl border border-line bg-card px-3 py-2 text-xs text-ink-muted">
                        <span className="font-semibold text-ink">
                          If you still go:{' '}
                        </span>
                        {evaluation.fallback}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Saved from Assistant Adjustments */}
          {savedPlans.length > 0 && (
            <section
              aria-labelledby="saved-assistant-plans-heading"
              className="rounded-3xl border border-accent/30 bg-card p-5 sm:p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BookmarkCheck
                    aria-hidden="true"
                    className="h-4 w-4 text-accent-text"
                  />
                  <h2
                    id="saved-assistant-plans-heading"
                    className="font-display text-base font-bold text-ink"
                  >
                    Saved from Assistant
                  </h2>
                </div>
                <span className="text-xs text-ink-muted">
                  {savedPlans.length}{' '}
                  {savedPlans.length === 1 ? 'adjustment' : 'adjustments'}
                </span>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                {savedPlans.map((saved, index) => {
                  const planId = saved.id ?? '';
                  return (
                    <article
                      key={planId || `${saved.title}-${index}`}
                      className="flex flex-col justify-between rounded-2xl border border-line bg-elevated/60 p-4"
                    >
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-full border border-accent/35 bg-accent/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent-text">
                              Saved from Assistant
                            </span>
                            <span className="rounded-full border border-line bg-card px-2 py-0.5 text-[11px] font-medium text-ink">
                              {saved.day_scope === 'tomorrow'
                                ? 'Tomorrow'
                                : 'Today'}
                            </span>
                          </div>

                          {planId !== '' && (
                            <button
                              type="button"
                              onClick={() => onDeleteSavedPlan(planId)}
                              aria-label={`Remove ${saved.title}`}
                              className="inline-flex min-h-[30px] min-w-[30px] items-center justify-center rounded-lg border border-line bg-card text-ink-muted transition hover:border-rose-500/40 hover:text-rose-500"
                            >
                              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                          <Clock className="h-3.5 w-3.5 text-accent-text" />
                          <span>{saved.time_window}</span>
                          {saved.member_name && (
                            <span className="rounded-full border border-line bg-card px-2 py-0.5 text-[11px] text-ink">
                              {saved.member_name}
                            </span>
                          )}
                        </div>

                        <h3 className="font-display text-sm font-bold text-ink">
                          {saved.title}
                        </h3>
                        <p className="text-xs leading-relaxed text-ink-muted">
                          {saved.action}
                        </p>

                        {saved.trade_off && (
                          <div className="rounded-xl border border-line bg-card px-3 py-2 text-xs text-ink-muted">
                            <span className="font-semibold text-ink">
                              If you still go:{' '}
                            </span>
                            {saved.trade_off}
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Today vs. Tomorrow */}
      {outlook !== null && (
        <section
          aria-labelledby="tomorrow-outlook-heading"
          className="rounded-3xl border border-line bg-card p-5 sm:p-6"
        >
          {(() => {
            const meta = getOutlookTrendMeta(outlook.comparison);
            const TrendIcon = meta.Icon;
            return (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2
                    id="tomorrow-outlook-heading"
                    className="font-display text-base font-bold text-ink"
                  >
                    Today vs. Tomorrow
                  </h2>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${meta.badgeClass}`}
                  >
                    <TrendIcon aria-hidden="true" className="h-3.5 w-3.5" />
                    <span>{meta.label}</span>
                  </span>
                </div>

                <p className="text-sm leading-relaxed text-ink">
                  {outlook.summary}
                </p>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <div className="rounded-2xl border border-line bg-elevated/60 px-3.5 py-2.5">
                    <p className="text-[11px] text-ink-muted">
                      Tomorrow avg NAQI
                    </p>
                    <p className="tabular-nums mt-0.5 text-sm font-bold text-ink">
                      {outlook.avg_naqi} (today {conditions.naqi.index})
                    </p>
                  </div>
                  <div className="rounded-2xl border border-line bg-elevated/60 px-3.5 py-2.5">
                    <p className="text-[11px] text-ink-muted">Tomorrow peak</p>
                    <p className="tabular-nums mt-0.5 text-sm font-bold text-ink">
                      NAQI {outlook.peak_naqi} around {outlook.peak_time}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-line bg-elevated/60 px-3.5 py-2.5">
                    <p className="text-[11px] text-ink-muted">
                      Best outdoor window
                    </p>
                    <p className="tabular-nums mt-0.5 text-sm font-bold text-accent-text">
                      {outlook.best_window}
                    </p>
                  </div>
                </div>
              </div>
            );
          })()}
        </section>
      )}

      {/* Smart Suggestions */}
      {insights.length > 0 && (
        <section
          aria-labelledby="smart-suggestions-heading"
          className="rounded-3xl border border-line bg-card p-5 sm:p-6"
        >
          <div className="flex items-center gap-2">
            <Sparkles aria-hidden="true" className="h-4 w-4 text-accent-text" />
            <h2
              id="smart-suggestions-heading"
              className="font-display text-base font-bold text-ink"
            >
              Smart Suggestions
            </h2>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
            {insights.map((ins) => {
              const Icon = getInsightIcon(ins.category);
              return (
                <div
                  key={`${ins.category}-${ins.title}`}
                  className="rounded-2xl border border-line bg-elevated/55 p-4"
                >
                  <div className="flex items-center gap-2">
                    <Icon
                      aria-hidden="true"
                      className="h-4 w-4 shrink-0 text-accent-text"
                    />
                    <p className="text-sm font-semibold text-ink">
                      {ins.title}
                    </p>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                    {ins.detail}
                  </p>
                  <p className="mt-2 text-xs text-accent-text">
                    <strong className="font-semibold">Direct impact:</strong>{' '}
                    {ins.direct_impact}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Household member filter + shield when multiple members */}
      {!isSoloMode && memberAlerts.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted">
              <Users className="h-3.5 w-3.5" />
              Member focus:
            </span>
            <button
              type="button"
              onClick={() => onSelectMemberFilter(null)}
              aria-pressed={selectedMemberFilter === null}
              className={`min-h-[34px] rounded-full border px-3 py-1 text-xs font-medium transition ${
                selectedMemberFilter === null
                  ? 'border-accent bg-accent/15 text-accent-text'
                  : 'border-line bg-elevated text-ink-muted hover:text-ink'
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
                      ? 'border-accent bg-accent/15 text-accent-text'
                      : 'border-line bg-elevated text-ink-muted hover:text-ink'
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

      {/* 24-hour PM2.5 forecast chart */}
      <ForecastStrip hourlyWindow={conditions.hourly_window} />

      {/* Daily safety checklist & Copy safety brief */}
      <RoutinePanel
        plan={plan}
        displayName={profile.displayName}
        selectedMemberFilter={selectedMemberFilter}
        hasCustomRoutines={routines.length > 0}
      />

      {/* Responsive Add / Edit Routine Overlay */}
      {isModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="routine-modal-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsModalOpen(false);
              setEditingId(null);
            }
          }}
        >
          <form
            onSubmit={handleSaveRoutine}
            className="w-full max-w-lg rounded-t-3xl border border-line bg-card p-5 text-ink shadow-2xl sm:rounded-3xl sm:p-6"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line sm:hidden" />

            <div className="flex items-center justify-between gap-2">
              <h2
                id="routine-modal-title"
                className="font-display text-lg font-bold text-ink"
              >
                {editingId !== null ? 'Edit routine' : 'Add routine'}
              </h2>
              <button
                type="button"
                aria-label="Close routine editor"
                onClick={() => {
                  setIsModalOpen(false);
                  setEditingId(null);
                }}
                className="rounded-xl border border-line bg-elevated p-1.5 text-ink-muted hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="dayplan-routine-name"
                  className="block text-xs font-medium text-ink-muted"
                >
                  Activity name
                </label>
                <input
                  id="dayplan-routine-name"
                  type="text"
                  maxLength={60}
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="e.g. Grocery shopping, School drop-off"
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="dayplan-routine-start"
                    className="block text-xs font-medium text-ink-muted"
                  >
                    Start time
                  </label>
                  <input
                    id="dayplan-routine-start"
                    type="time"
                    min="05:00"
                    max="21:00"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="dayplan-routine-end"
                    className="block text-xs font-medium text-ink-muted"
                  >
                    End time
                  </label>
                  <input
                    id="dayplan-routine-end"
                    type="time"
                    min="05:00"
                    max="21:00"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                  />
                </div>
              </div>
              <p className="text-[11px] text-ink-muted">
                Daily habits are checked during waking hours (5:00 AM – 9:00 PM).
              </p>

              <div className="flex flex-wrap items-center gap-3">
                <div
                  role="group"
                  aria-label="Indoor or outdoor routine"
                  className="inline-flex rounded-xl border border-line bg-elevated p-0.5"
                >
                  <button
                    type="button"
                    aria-pressed={isOutdoor}
                    onClick={() => setIsOutdoor(true)}
                    className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-semibold transition ${
                      isOutdoor
                        ? 'bg-accent text-accent-ink'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Outdoor
                  </button>
                  <button
                    type="button"
                    aria-pressed={!isOutdoor}
                    onClick={() => setIsOutdoor(false)}
                    className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg px-3 py-1 text-xs font-semibold transition ${
                      !isOutdoor
                        ? 'bg-accent text-accent-ink'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    <Home className="h-3 w-3" />
                    Indoor
                  </button>
                </div>

                <div
                  role="group"
                  aria-label="Schedule days"
                  className="inline-flex rounded-xl border border-line bg-elevated p-0.5"
                >
                  {(
                    [
                      ['daily', 'Every day'],
                      ['weekday', 'Weekday'],
                      ['weekend', 'Weekend'],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      aria-pressed={routineDayType === val}
                      onClick={() => setRoutineDayType(val)}
                      className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                        routineDayType === val
                          ? 'bg-accent text-accent-ink'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              {householdMembers.length > 0 && (
                <div>
                  <span className="block text-xs font-medium text-ink-muted">
                    Who is this for? (optional)
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setMemberName('')}
                      className={`rounded-full border px-2.5 py-1 text-xs ${
                        memberName === ''
                          ? 'border-accent bg-accent/15 text-accent-text'
                          : 'border-line bg-elevated text-ink-muted'
                      }`}
                    >
                      Everyone
                    </button>
                    {householdMembers.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMemberName(m.name)}
                        className={`rounded-full border px-2.5 py-1 text-xs ${
                          memberName === m.name
                            ? 'border-accent bg-accent/15 text-accent-text'
                            : 'border-line bg-elevated text-ink-muted'
                        }`}
                      >
                        {m.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {formError !== '' && (
                <p role="alert" className="text-xs font-medium text-rose-500">
                  {formError}
                </p>
              )}
            </div>

            <div className="mt-5 flex items-center justify-end gap-2 border-t border-line pt-4">
              <button
                type="button"
                onClick={() => {
                  setIsModalOpen(false);
                  setEditingId(null);
                }}
                className="rounded-xl border border-line bg-elevated px-4 py-2 text-xs font-semibold text-ink-muted hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink transition hover:opacity-90"
              >
                {editingId !== null ? 'Save routine' : 'Add routine'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
