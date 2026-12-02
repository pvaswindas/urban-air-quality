import { getCpcbBandMeta } from '../lib/todayBriefing';
import type { SavedPlace, TimelineResponse } from '../types/conditions';
import { PlaceCategoryIcon } from './PlaceCategoryIcon';

interface PlaceTimelineCardProps {
  savedPlaces: SavedPlace[];
  timeline: TimelineResponse | null;
  isLoading: boolean;
  activePlaceId: string | null;
  onOpenPlacesModal: () => void;
  onSelectPlace: (place: SavedPlace) => void;
}

/**
 * Displays the user's chronological "Your day across places" air-quality timeline,
 * or a 1-tap prompt to add regular places when fewer than 2 are saved.
 */
export function PlaceTimelineCard({
  savedPlaces,
  timeline,
  isLoading,
  activePlaceId,
  onOpenPlacesModal,
  onSelectPlace,
}: PlaceTimelineCardProps): JSX.Element {
  if (savedPlaces.length < 2) {
    return (
      <section
        aria-labelledby="place-timeline-heading"
        className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-line bg-card p-5 sm:p-6"
      >
        <div>
          <h2
            id="place-timeline-heading"
            className="font-display text-base font-bold text-ink"
          >
            Your day across places
          </h2>
          <p className="mt-1 text-xs text-ink-muted">
            Save Home, Office, School, or Gym to see air quality across your
            daily stops in one view.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenPlacesModal}
          className="rounded-xl border border-accent/40 bg-accent/15 px-4 py-2 text-xs font-semibold text-accent-text transition-colors duration-200 hover:bg-accent/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          Add your regular places
        </button>
      </section>
    );
  }

  const stops = timeline?.stops ?? [];

  return (
    <section
      aria-labelledby="place-timeline-heading"
      className="rounded-3xl border border-line bg-card p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="place-timeline-heading"
            className="font-display text-base font-bold text-ink"
          >
            Your day across places
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Tap any stop to switch the dashboard to that location.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenPlacesModal}
          className="text-xs font-semibold text-accent-text hover:underline"
        >
          Manage places
        </button>
      </div>

      {isLoading && stops.length === 0 ? (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="skeleton-shimmer h-24 rounded-2xl border border-line" />
          <div className="skeleton-shimmer h-24 rounded-2xl border border-line" />
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {stops.map((stop) => {
            const matchedPlace = savedPlaces.find(
              (p) => p.id === stop.place_id,
            );
            const isActive = activePlaceId === stop.place_id;
            const band = getCpcbBandMeta(stop.naqi);
            return (
              <button
                key={stop.place_id}
                type="button"
                disabled={matchedPlace === undefined}
                onClick={() => {
                  if (matchedPlace !== undefined) {
                    onSelectPlace(matchedPlace);
                  }
                }}
                className={`flex flex-col justify-between rounded-2xl border p-4 text-left transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                  isActive
                    ? 'border-accent/55 bg-accent/10'
                    : 'border-line bg-elevated/70 hover:border-ink-muted/40 hover:bg-elevated'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <PlaceCategoryIcon
                        category={stop.category}
                        className="h-4 w-4 shrink-0 text-accent-text"
                      />
                      <span className="truncate text-sm font-bold text-ink">
                        {stop.label}
                      </span>
                    </div>
                    <p className="tabular-nums mt-0.5 text-[11px] text-ink-muted">
                      {stop.time_window} · {stop.city}
                    </p>
                  </div>

                  <span
                    className={`tabular-nums shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${band.badgeClass}`}
                  >
                    NAQI {stop.naqi}
                  </span>
                </div>

                <div className="mt-3 flex items-center justify-between gap-2 text-[11px]">
                  <span className="line-clamp-2 text-ink-muted">
                    {stop.guidance}
                  </span>
                  {stop.mask_needed && (
                    <span className="status-badge-poor shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold">
                      N95
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
