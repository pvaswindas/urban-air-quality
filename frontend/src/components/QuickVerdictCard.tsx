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
} {
  switch (verdict) {
    case 'go':
      return {
        badge: 'status-badge-good',
        badgeText: 'Go',
      };
    case 'modify':
      return {
        badge: 'status-badge-moderate',
        badgeText: 'Modify',
      };
    case 'skip':
      return {
        badge: 'status-badge-verypoor',
        badgeText: 'Skip',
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
      className="surface-card rounded-3xl border border-line bg-card p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="quick-verdict-heading"
            className="font-display text-base font-bold text-ink"
          >
            Should I do this now?
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Tap an activity for an instant safety check tailored to your home
            and family.
          </p>
        </div>
      </div>

      <div className="mt-4 flex gap-2 overflow-x-auto pb-1 no-scrollbar">
        {ACTIVITIES.map((item) => {
          const active = selectedActivity === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => void handleSelect(item.id)}
              aria-pressed={active}
              className={`shrink-0 rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                active
                  ? 'border-accent bg-accent text-accent-ink'
                  : 'border-line bg-elevated/70 text-ink hover:border-accent/50 hover:bg-elevated'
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
          className="skeleton-shimmer mt-4 h-24 rounded-2xl border border-line"
        />
      )}

      {!isLoading && errorMessage !== '' && (
        <p role="alert" className="mt-3 text-xs text-rose-500">
          {errorMessage}
        </p>
      )}

      {!isLoading && verdict !== null && styles !== null && (
        <div className="mt-4 rounded-2xl border border-line bg-elevated/60 p-4 transition-colors duration-200">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-ink">
              {verdict.headline}
            </h3>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${styles.badge}`}
            >
              {styles.badgeText}
            </span>
          </div>

          <p className="mt-1.5 text-xs leading-relaxed text-ink">
            {verdict.reason}
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line pt-2.5 text-xs">
            <span className="text-ink">
              <strong className="font-semibold text-accent-text">Tip:</strong>{' '}
              {verdict.gear_tip}
            </span>
            {verdict.best_window !== null && (
              <span className="tabular-nums text-ink-muted">
                Cleaner window:{' '}
                <strong className="font-medium text-ink">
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
