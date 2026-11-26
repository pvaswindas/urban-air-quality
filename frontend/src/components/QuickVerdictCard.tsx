import { useEffect, useState } from 'react';
import { fetchQuickVerdict } from '../lib/api';
import type {
  VerdictActivityType,
  VerdictLevelType,
  VerdictResponse,
} from '../types/conditions';

interface QuickVerdictCardProps {
  locationKey: string;
  city?: string;
  lat?: number;
  lon?: number;
  getAuthHeaders: () => Promise<Record<string, string>>;
}

const ACTIVITIES: ReadonlyArray<{
  id: VerdictActivityType;
  label: string;
}> = [
  { id: 'go_for_run', label: 'Go for a run' },
  { id: 'open_windows', label: 'Open windows' },
  { id: 'two_wheeler_commute', label: 'Two-wheeler' },
  { id: 'kids_outdoor_play', label: 'Kids outdoor play' },
  { id: 'evening_walk', label: 'Evening walk' },
];

function getVerdictStyles(verdict: VerdictLevelType): {
  badge: string;
  badgeText: string;
  border: string;
} {
  switch (verdict) {
    case 'go':
      return {
        badge: 'border-emerald-400/40 bg-emerald-500/20 text-emerald-200',
        badgeText: 'Go',
        border: 'border-emerald-400/25 bg-emerald-950/25',
      };
    case 'modify':
      return {
        badge: 'border-amber-400/40 bg-amber-500/20 text-amber-200',
        badgeText: 'Modify',
        border: 'border-amber-400/25 bg-amber-950/25',
      };
    case 'skip':
      return {
        badge: 'border-rose-400/40 bg-rose-500/20 text-rose-200',
        badgeText: 'Skip',
        border: 'border-rose-400/25 bg-rose-950/25',
      };
  }
}

/**
 * 1-tap deterministic "Should I do this now?" activity verdict strip.
 */
export function QuickVerdictCard({
  locationKey,
  city,
  lat,
  lon,
  getAuthHeaders,
}: QuickVerdictCardProps): JSX.Element {
  const [selectedActivity, setSelectedActivity] =
    useState<VerdictActivityType | null>(null);
  const [verdict, setVerdict] = useState<VerdictResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');

  useEffect(() => {
    setSelectedActivity(null);
    setVerdict(null);
    setErrorMessage('');
  }, [locationKey]);

  const handleSelect = async (activity: VerdictActivityType): Promise<void> => {
    setSelectedActivity(activity);
    setIsLoading(true);
    setErrorMessage('');

    try {
      const headers = await getAuthHeaders();
      const payload =
        lat !== undefined && lon !== undefined
          ? { activity, lat, lon }
          : { activity, city };
      const res = await fetchQuickVerdict(payload, headers);
      setVerdict(res);
    } catch (err: unknown) {
      setVerdict(null);
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not evaluate activity.',
      );
    } finally {
      setIsLoading(false);
    }
  };

  const styles = verdict !== null ? getVerdictStyles(verdict.verdict) : null;

  return (
    <section
      aria-labelledby="quick-verdict-heading"
      className="surface-card rounded-3xl border border-white/[0.08] bg-slate-900/70 p-5 backdrop-blur-xl sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="quick-verdict-heading"
            className="text-base font-bold text-white"
          >
            Should I do this now?
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Tap an activity for an instant safety check tailored to your home
            and family.
          </p>
        </div>
      </div>

      <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
        {ACTIVITIES.map((item) => {
          const active = selectedActivity === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => void handleSelect(item.id)}
              aria-pressed={active}
              className={`shrink-0 rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 ${
                active
                  ? 'border-teal-400/50 bg-teal-400 text-slate-950'
                  : 'border-white/10 bg-white/[0.04] text-slate-200 hover:border-white/25 hover:bg-white/10'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {isLoading && (
        <div
          aria-label="Checking activity safety"
          className="skeleton-shimmer mt-4 h-24 rounded-2xl border border-white/10"
        />
      )}

      {!isLoading && errorMessage !== '' && (
        <p role="alert" className="mt-3 text-xs text-rose-300">
          {errorMessage}
        </p>
      )}

      {!isLoading && verdict !== null && styles !== null && (
        <div
          className={`mt-4 rounded-2xl border p-4 transition-colors duration-200 ${styles.border}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-white">{verdict.headline}</h3>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${styles.badge}`}
            >
              {styles.badgeText}
            </span>
          </div>

          <p className="mt-1.5 text-xs leading-relaxed text-slate-200">
            {verdict.reason}
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-white/[0.08] pt-2.5 text-xs">
            <span className="text-slate-200">
              <strong className="font-semibold text-teal-300">Tip:</strong>{' '}
              {verdict.gear_tip}
            </span>
            {verdict.best_window !== null && (
              <span className="tabular-nums text-slate-400">
                Cleaner window:{' '}
                <strong className="font-medium text-slate-200">
                  {verdict.best_window}
                </strong>
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
