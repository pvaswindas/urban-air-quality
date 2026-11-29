import { useState } from 'react';
import { Clock, Pencil, Plus, Trash2 } from 'lucide-react';
import { format12HourRange, format12HourTime } from '../lib/time';
import type {
  HouseholdMember,
  LifestyleActivity,
  RoutineDayType,
} from '../types/conditions';

interface UserRoutinesEditorProps {
  routines: LifestyleActivity[];
  members: HouseholdMember[];
  isLoading: boolean;
  onChange: (nextRoutines: LifestyleActivity[]) => void;
}

const ROUTINE_PRESETS: ReadonlyArray<{
  name: string;
  preferred_time: string;
  end_time: string;
  duration_min: number;
  intensity: 'low' | 'moderate' | 'high';
  outdoor: boolean;
}> = [
  {
    name: 'Morning walk',
    preferred_time: '06:00',
    end_time: '06:45',
    duration_min: 45,
    intensity: 'moderate',
    outdoor: true,
  },
  {
    name: 'Office commute',
    preferred_time: '09:00',
    end_time: '10:00',
    duration_min: 60,
    intensity: 'low',
    outdoor: true,
  },
  {
    name: 'Shopping / Errands',
    preferred_time: '17:00',
    end_time: '18:00',
    duration_min: 60,
    intensity: 'low',
    outdoor: true,
  },
  {
    name: 'Evening walk',
    preferred_time: '18:00',
    end_time: '18:45',
    duration_min: 45,
    intensity: 'moderate',
    outdoor: true,
  },
  {
    name: 'Outdoor workout',
    preferred_time: '06:30',
    end_time: '07:15',
    duration_min: 45,
    intensity: 'high',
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

/**
 * Interactive Day Plan routine builder letting users add presets, create custom
 * schedules with preferred time windows, edit times, or remove routines anytime.
 */
export function UserRoutinesEditor({
  routines,
  members,
  isLoading,
  onChange,
}: UserRoutinesEditorProps): JSX.Element {
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState<string>('');
  const [startTime, setStartTime] = useState<string>('07:00');
  const [endTime, setEndTime] = useState<string>('08:00');
  const [isOutdoor, setIsOutdoor] = useState<boolean>(true);
  const [dayType, setDayType] = useState<RoutineDayType>('daily');
  const [memberName, setMemberName] = useState<string>('');

  const resetForm = (): void => {
    setIsFormOpen(false);
    setEditingId(null);
    setNameInput('');
    setStartTime('07:00');
    setEndTime('08:00');
    setIsOutdoor(true);
    setDayType('daily');
    setMemberName('');
  };

  const openNewForm = (): void => {
    setEditingId(null);
    setNameInput('');
    setStartTime('07:00');
    setEndTime('08:00');
    setIsOutdoor(true);
    setDayType('daily');
    setMemberName('');
    setIsFormOpen(true);
  };

  const openEditForm = (item: LifestyleActivity): void => {
    setEditingId(item.id);
    setNameInput(item.name);
    setStartTime(item.preferred_time);
    setEndTime(item.end_time ?? item.preferred_time);
    setIsOutdoor(item.outdoor);
    setDayType(item.day_type ?? 'daily');
    setMemberName(item.member_name ?? '');
    setIsFormOpen(true);
  };

  const handleAddPreset = (
    preset: (typeof ROUTINE_PRESETS)[number],
  ): void => {
    if (routines.length >= 8) {
      return;
    }
    const alreadyAdded = routines.some(
      (r) =>
        r.name.trim().toLowerCase() === preset.name.toLowerCase() &&
        r.preferred_time === preset.preferred_time,
    );
    if (alreadyAdded) {
      return;
    }
    const nextItem: LifestyleActivity = {
      id: `rt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: preset.name,
      preferred_time: preset.preferred_time,
      end_time: preset.end_time,
      duration_min: preset.duration_min,
      intensity: preset.intensity,
      outdoor: preset.outdoor,
      day_type: 'daily',
      member_name: null,
    };
    onChange([...routines, nextItem]);
  };

  const handleSaveForm = (): void => {
    const trimmed = nameInput.trim();
    if (trimmed === '') {
      return;
    }
    const durationMin = computeDurationMinutes(startTime, endTime, 45);
    const cleanEnd =
      endTime.trim() !== '' && endTime.trim() !== startTime.trim()
        ? endTime.trim()
        : null;
    const cleanMember = memberName.trim() !== '' ? memberName.trim() : null;

    if (editingId !== null) {
      const updated = routines.map((item) =>
        item.id === editingId
          ? {
              ...item,
              name: trimmed.slice(0, 60),
              preferred_time: startTime,
              end_time: cleanEnd,
              duration_min: durationMin,
              outdoor: isOutdoor,
              day_type: dayType,
              member_name: cleanMember,
            }
          : item,
      );
      onChange(updated);
      resetForm();
      return;
    }

    if (routines.length >= 8) {
      return;
    }
    const nextItem: LifestyleActivity = {
      id: `rt-${Date.now()}`,
      name: trimmed.slice(0, 60),
      preferred_time: startTime,
      end_time: cleanEnd,
      duration_min: durationMin,
      intensity: 'moderate',
      outdoor: isOutdoor,
      day_type: dayType,
      member_name: cleanMember,
    };
    onChange([...routines, nextItem]);
    resetForm();
  };

  const handleRemove = (id: string): void => {
    onChange(routines.filter((r) => r.id !== id));
    if (editingId === id) {
      resetForm();
    }
  };

  return (
    <section
      aria-labelledby="user-routines-heading"
      className="surface-card space-y-4 rounded-3xl border border-white/[0.08] bg-slate-900/70 p-5 backdrop-blur-xl sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3
            id="user-routines-heading"
            className="text-base font-semibold text-white"
          >
            Your daily routines
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Add your own activities and times so your Day Plan evaluates your
            actual schedule.
          </p>
        </div>

        <button
          type="button"
          disabled={isLoading || routines.length >= 8}
          onClick={openNewForm}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-teal-400/35 bg-teal-400/15 px-3 py-1.5 text-xs font-semibold text-teal-200 transition hover:bg-teal-400/25 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
        >
          <Plus aria-hidden="true" className="h-3.5 w-3.5" />
          <span>Custom routine</span>
        </button>
      </div>

      {/* Quick-add preset buttons */}
      <div className="space-y-1.5">
        <p className="text-[11px] font-medium text-slate-400">
          Quick add presets
        </p>
        <div className="flex flex-wrap gap-2">
          {ROUTINE_PRESETS.map((preset) => {
            const exists = routines.some(
              (r) =>
                r.name.trim().toLowerCase() === preset.name.toLowerCase() &&
                r.preferred_time === preset.preferred_time,
            );
            return (
              <button
                key={preset.name}
                type="button"
                disabled={isLoading || exists || routines.length >= 8}
                onClick={() => handleAddPreset(preset)}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-3 py-1 text-xs font-medium text-slate-200 transition hover:border-teal-400/40 hover:bg-teal-400/10 hover:text-white disabled:cursor-default disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
              >
                <Plus aria-hidden="true" className="h-3 w-3 text-teal-300" />
                <span>{preset.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Inline Add / Edit Routine Form */}
      {isFormOpen && (
        <div
          aria-label="Routine editor"
          className="space-y-3 rounded-2xl border border-teal-400/25 bg-slate-950/75 p-4"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <label
                htmlFor="dayplan-routine-name"
                className="block text-xs font-medium text-slate-300"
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
                className="mt-1 min-h-[40px] w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="dayplan-routine-start"
                className="block text-xs font-medium text-slate-300"
              >
                Start time
              </label>
              <input
                id="dayplan-routine-start"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="mt-1 min-h-[40px] w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="dayplan-routine-end"
                className="block text-xs font-medium text-slate-300"
              >
                End time
              </label>
              <input
                id="dayplan-routine-end"
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="mt-1 min-h-[40px] w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="Indoor or outdoor routine"
              className="inline-flex rounded-xl border border-white/15 bg-slate-900 p-0.5"
            >
              <button
                type="button"
                aria-pressed={isOutdoor}
                onClick={() => setIsOutdoor(true)}
                className={`min-h-[32px] rounded-lg px-3 py-1 text-xs font-medium transition ${
                  isOutdoor
                    ? 'bg-teal-400 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Outdoor
              </button>
              <button
                type="button"
                aria-pressed={!isOutdoor}
                onClick={() => setIsOutdoor(false)}
                className={`min-h-[32px] rounded-lg px-3 py-1 text-xs font-medium transition ${
                  !isOutdoor
                    ? 'bg-teal-400 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Indoor
              </button>
            </div>

            <div
              role="group"
              aria-label="Routine day frequency"
              className="inline-flex rounded-xl border border-white/15 bg-slate-900 p-0.5"
            >
              {(['daily', 'weekday', 'weekend'] as const).map((dt) => (
                <button
                  key={dt}
                  type="button"
                  aria-pressed={dayType === dt}
                  onClick={() => setDayType(dt)}
                  className={`min-h-[32px] rounded-lg px-2.5 py-1 text-xs font-medium capitalize transition ${
                    dayType === dt
                      ? 'bg-white/15 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {dt}
                </button>
              ))}
            </div>

            {members.length > 0 && (
              <div className="flex items-center gap-2">
                <label
                  htmlFor="dayplan-routine-member"
                  className="text-xs text-slate-400"
                >
                  For:
                </label>
                <select
                  id="dayplan-routine-member"
                  value={memberName}
                  onChange={(e) => setMemberName(e.target.value)}
                  className="min-h-[34px] rounded-xl border border-white/15 bg-slate-900 px-2.5 py-1 text-xs text-white"
                >
                  <option value="">Self / Household</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.name}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={nameInput.trim() === '' || isLoading}
              onClick={handleSaveForm}
              className="min-h-[38px] rounded-xl bg-teal-400 px-4 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-teal-300 disabled:opacity-45"
            >
              {editingId !== null ? 'Save routine' : 'Add routine'}
            </button>
            <button
              type="button"
              onClick={resetForm}
              className="min-h-[38px] rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/10"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Saved routines list or clean prompt */}
      {routines.length > 0 ? (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {routines.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/60 px-3.5 py-2.5"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white">
                  {item.name}
                </p>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                  <span className="inline-flex items-center gap-1 text-teal-300">
                    <Clock aria-hidden="true" className="h-3 w-3" />
                    {formatRoutineWindow(item)}
                  </span>
                  <span>·</span>
                  <span>{item.outdoor ? 'Outdoor' : 'Indoor'}</span>
                  {item.member_name && (
                    <>
                      <span>·</span>
                      <span className="text-slate-200">{item.member_name}</span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => openEditForm(item)}
                  aria-label={`Edit ${item.name}`}
                  className="inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 transition hover:border-teal-400/40 hover:text-white"
                >
                  <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleRemove(item.id)}
                  aria-label={`Remove ${item.name}`}
                  className="inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-400 transition hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-rose-200"
                >
                  <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-white/15 bg-slate-950/40 p-4 text-xs leading-relaxed text-slate-300">
          No personal routines added yet. Pick a quick preset above or add your
          own schedule to get specific time-by-time precautions below. General
          waking-hour guidance is shown until you add yours.
        </div>
      )}
    </section>
  );
}
