import { type FormEvent, useState } from 'react';
import { logDailyCheckIn } from '../lib/api';
import { useAuth } from '../lib/auth';
import type {
  ConditionsResponse,
  MemoryResponse,
  SymptomType,
} from '../types/conditions';

interface ExposureMemoryCardProps {
  userId: string;
  isAuthenticated: boolean;
  conditions: ConditionsResponse;
  memory: MemoryResponse | null;
  onCheckInSuccess: (updated: MemoryResponse) => void;
}

const SYMPTOM_OPTIONS: readonly { value: SymptomType; label: string }[] = [
  { value: 'none', label: 'No symptoms' },
  { value: 'cough', label: 'Cough' },
  { value: 'eye_irritation', label: 'Eye irritation' },
  { value: 'throat_irritation', label: 'Throat irritation' },
  { value: 'breathlessness', label: 'Breathlessness' },
  { value: 'fatigue', label: 'Fatigue' },
  { value: 'headache', label: 'Headache' },
];

const MINUTE_PRESETS: readonly number[] = [15, 30, 60, 120];

function formatSymptomLabel(slug: string): string {
  const matched = SYMPTOM_OPTIONS.find((opt) => opt.value === slug);
  if (matched !== undefined) {
    return matched.label;
  }
  const spaced = slug.replace(/_/g, ' ').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function getBarColor(naqi: number): string {
  if (naqi <= 100) {
    return 'bg-emerald-400';
  }
  if (naqi <= 200) {
    return 'bg-amber-400';
  }
  if (naqi <= 300) {
    return 'bg-orange-400';
  }
  return 'bg-rose-500';
}

/**
 * Interactive Daily Check-In & 7-Day Exposure Memory bento card.
 *
 * Allows 1-tap logging of outdoor duration, N95 mask adherence, and symptoms,
 * displays a 7-day NAQI exposure strip, and triggers a routine refresh.
 */
export function ExposureMemoryCard({
  userId,
  isAuthenticated,
  conditions,
  memory,
  onCheckInSuccess,
}: ExposureMemoryCardProps): JSX.Element {
  const { getAuthHeaders } = useAuth();
  const [outdoorMinutes, setOutdoorMinutes] = useState<number>(30);
  const [woreN95, setWoreN95] = useState<boolean>(
    conditions.safety.mask_tier === 'n95_mandatory' ||
      conditions.safety.mask_tier === 'n95_recommended',
  );
  const [symptoms, setSymptoms] = useState<SymptomType[]>(['none']);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');

  const toggleSymptom = (value: SymptomType): void => {
    if (value === 'none') {
      setSymptoms(['none']);
      return;
    }
    setSymptoms((prev) => {
      const withoutNone = prev.filter((item) => item !== 'none');
      if (withoutNone.includes(value)) {
        const next = withoutNone.filter((item) => item !== value);
        return next.length > 0 ? next : ['none'];
      }
      return [...withoutNone, value];
    });
  };

  const handleSubmit = async (
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> => {
    event.preventDefault();
    setIsSubmitting(true);
    setErrorMessage('');
    setStatusMessage('');

    try {
      const headers = await getAuthHeaders();
      const updated = await logDailyCheckIn(
        userId,
        {
          city: conditions.location.name,
          naqi: conditions.naqi.index,
          pm2_5: conditions.pollutants.pm2_5 ?? 0,
          outdoor_minutes: outdoorMinutes,
          wore_n95: woreN95,
          symptoms,
        },
        headers,
      );
      setStatusMessage(
        'Check-in saved. Refreshing your routine with 7-day memory...',
      );
      onCheckInSuccess(updated);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not save daily check-in.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const summary = memory?.summary ?? null;

  return (
    <section
      aria-labelledby="exposure-memory-heading"
      className="surface-card rounded-3xl border border-white/[0.08] bg-slate-900/70 p-5 backdrop-blur-xl sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="exposure-memory-heading"
            className="text-base font-bold text-white sm:text-lg"
          >
            Daily check-in &amp; 7-day exposure
          </h2>
          <p className="text-xs text-slate-400">
            Log today&apos;s outdoor time and symptoms to adapt your routine
          </p>
        </div>

        <span
          className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${
            isAuthenticated
              ? 'border-sky-400/30 bg-sky-500/15 text-sky-200'
              : 'border-white/15 bg-white/5 text-slate-300'
          }`}
        >
          {isAuthenticated ? 'Synced to your account' : 'Saved on this device'}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-4 lg:col-span-7"
        >
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
            <span className="rounded-lg border border-white/10 bg-slate-900/60 px-2.5 py-1">
              City: <strong className="text-white">{conditions.location.name}</strong>
            </span>
            <span className="rounded-lg border border-white/10 bg-slate-900/60 px-2.5 py-1">
              NAQI: <strong className="text-white">{conditions.naqi.index}</strong>
            </span>
            <span className="rounded-lg border border-white/10 bg-slate-900/60 px-2.5 py-1">
              PM2.5:{' '}
              <strong className="text-white">
                {conditions.pollutants.pm2_5 ?? 0} µg/m³
              </strong>
            </span>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs">
              <label
                htmlFor="outdoor-minutes-slider"
                className="font-medium text-slate-300"
              >
                Outdoor time today
              </label>
              <span className="font-mono font-semibold text-teal-300">
                {outdoorMinutes} min
              </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {MINUTE_PRESETS.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => setOutdoorMinutes(mins)}
                  className={`rounded-full border px-2.5 py-0.5 text-xs ${
                    outdoorMinutes === mins
                      ? 'border-teal-400 bg-teal-400/20 text-teal-200'
                      : 'border-white/10 text-slate-300 hover:border-white/25'
                  }`}
                >
                  {mins}m
                </button>
              ))}
              <input
                id="outdoor-minutes-slider"
                type="range"
                min={0}
                max={240}
                step={5}
                value={Math.min(240, outdoorMinutes)}
                onChange={(e) => setOutdoorMinutes(Number(e.target.value))}
                className="min-w-[120px] flex-1 accent-teal-400"
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-200">
            <input
              type="checkbox"
              checked={woreN95}
              onChange={(e) => setWoreN95(e.target.checked)}
              className="h-4 w-4 rounded border-white/20 bg-slate-950 text-teal-400"
            />
            Wore a fitted N95 / FFP2 mask outdoors today
          </label>

          <div>
            <span className="block text-xs font-medium text-slate-300">
              Any symptoms today?
            </span>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {SYMPTOM_OPTIONS.map((opt) => {
                const active = symptoms.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => toggleSymptom(opt.value)}
                    aria-pressed={active}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                      active
                        ? 'border-teal-400 bg-teal-400/20 text-teal-200'
                        : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-lg bg-teal-400 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-teal-300 disabled:opacity-50"
            >
              {isSubmitting ? 'Saving...' : 'Save daily check-in'}
            </button>
            {statusMessage !== '' && (
              <span className="text-xs text-emerald-300">{statusMessage}</span>
            )}
            {errorMessage !== '' && (
              <span className="text-xs text-rose-400">{errorMessage}</span>
            )}
          </div>
        </form>

        <div className="flex flex-col justify-between rounded-xl border border-white/10 bg-slate-900/60 p-4 lg:col-span-5">
          <div>
            <h3 className="text-sm font-semibold text-white">
              7-day exposure summary
            </h3>

            {summary !== null && summary.days_logged > 0 ? (
              <>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg border border-white/10 bg-slate-950/60 p-2">
                    <dt className="text-[10px] text-slate-400">Avg NAQI</dt>
                    <dd className="mt-0.5 text-base font-bold text-white">
                      {summary.avg_naqi ?? '—'}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-slate-950/60 p-2">
                    <dt className="text-[10px] text-slate-400">Mask rate</dt>
                    <dd className="mt-0.5 text-base font-bold text-teal-300">
                      {summary.mask_adherence_pct}%
                    </dd>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-slate-950/60 p-2">
                    <dt className="text-[10px] text-slate-400">Severe days</dt>
                    <dd className="mt-0.5 text-base font-bold text-rose-300">
                      {summary.severe_days}
                    </dd>
                  </div>
                </dl>

                <div className="mt-4">
                  <p className="text-[11px] text-slate-400">
                    Logged days ({summary.days_logged}/7)
                  </p>
                  <div className="mt-2 flex h-16 items-end gap-2">
                    {summary.checkins.map((rec) => {
                      const heightPct = Math.max(
                        18,
                        Math.min(100, Math.round((rec.naqi / 500) * 100)),
                      );
                      return (
                        <div
                          key={rec.date_key}
                          className="flex flex-1 flex-col items-center gap-1"
                          title={`${rec.date_key}: NAQI ${rec.naqi} (${rec.city})`}
                        >
                          <div className="flex h-12 w-full items-end">
                            <div
                              className={`w-full rounded-t ${getBarColor(rec.naqi)}`}
                              style={{ height: `${heightPct}%` }}
                            />
                          </div>
                          <span className="font-mono text-[10px] text-slate-400">
                            {rec.date_key.slice(5)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : (
              <p className="mt-3 text-xs leading-relaxed text-slate-400">
                No check-ins logged in the past 7 days yet. Save today&apos;s
                exposure on the left to start tracking your personal trend.
              </p>
            )}
          </div>

          {summary !== null && summary.recent_symptoms.length > 0 && (
            <div className="mt-3 rounded-lg border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              Recent symptoms:{' '}
              <span className="font-medium">
                {summary.recent_symptoms.map(formatSymptomLabel).join(', ')}
              </span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
