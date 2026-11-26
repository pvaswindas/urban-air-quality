import type { SavedPlace, TimelineResponse } from '../types/conditions';

interface PlaceTimelineCardProps {
  savedPlaces: SavedPlace[];
  timeline: TimelineResponse | null;
  isLoading: boolean;
  activePlaceId: string | null;
  onOpenPlacesModal: () => void;
  onSelectPlace: (place: SavedPlace) => void;
}

function getCategoryIcon(category: string): string {
  switch (category) {
    case 'home':
      return '🏠';
    case 'office':
      return '💼';
    case 'gym':
      return '🏋️';
    case 'school':
      return '🎒';
    case 'cafe':
      return '☕';
    case 'mall':
      return '🛍️';
    default:
      return '📍';
  }
}

function getStopBadgeClass(naqi: number): string {
  if (naqi <= 100) {
    return 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200';
  }
  if (naqi <= 200) {
    return 'border-amber-400/35 bg-amber-500/15 text-amber-200';
  }
  return 'border-rose-400/35 bg-rose-500/15 text-rose-200';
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
        className="surface-card flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-white/[0.08] bg-slate-900/70 p-5 backdrop-blur-xl sm:p-6"
      >
        <div>
          <h2
            id="place-timeline-heading"
            className="text-base font-bold text-white"
          >
            Your day across places
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Save Home, Office, School, or Gym to see air quality across your
            daily stops in one view.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenPlacesModal}
          className="rounded-xl border border-teal-400/35 bg-teal-500/15 px-4 py-2 text-xs font-semibold text-teal-200 transition-colors duration-200 hover:bg-teal-500/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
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
      className="surface-card rounded-3xl border border-white/[0.08] bg-slate-900/70 p-5 backdrop-blur-xl sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="place-timeline-heading"
            className="text-base font-bold text-white"
          >
            Your day across places
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Tap any stop to switch the dashboard to that location.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenPlacesModal}
          className="text-xs font-semibold text-teal-300 hover:underline"
        >
          Manage places
        </button>
      </div>

      {isLoading && stops.length === 0 ? (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="skeleton-shimmer h-24 rounded-2xl border border-white/10" />
          <div className="skeleton-shimmer h-24 rounded-2xl border border-white/10" />
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {stops.map((stop) => {
            const matchedPlace = savedPlaces.find(
              (p) => p.id === stop.place_id,
            );
            const isActive = activePlaceId === stop.place_id;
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
                className={`flex flex-col justify-between rounded-2xl border p-4 text-left transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 ${
                  isActive
                    ? 'border-teal-400/45 bg-teal-500/10'
                    : 'border-white/[0.08] bg-slate-950/60 hover:border-white/20 hover:bg-slate-950/80'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span aria-hidden="true">
                        {getCategoryIcon(stop.category)}
                      </span>
                      <span className="truncate text-sm font-bold text-white">
                        {stop.label}
                      </span>
                    </div>
                    <p className="tabular-nums mt-0.5 text-[11px] text-slate-400">
                      {stop.time_window} · {stop.city}
                    </p>
                  </div>

                  <span
                    className={`tabular-nums shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${getStopBadgeClass(stop.naqi)}`}
                  >
                    NAQI {stop.naqi}
                  </span>
                </div>

                <div className="mt-3 flex items-center justify-between gap-2 text-[11px]">
                  <span className="line-clamp-2 text-slate-300">
                    {stop.guidance}
                  </span>
                  {stop.mask_needed && (
                    <span className="shrink-0 rounded-md border border-amber-400/30 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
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
