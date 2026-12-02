import { useState } from 'react';
import { Compass, Crosshair, Info, MapPin } from 'lucide-react';
import { LocationAutocomplete } from '../components/LocationAutocomplete';
import { PlaceTimelineCard } from '../components/PlaceTimelineCard';
import { SavedPlacesManager } from '../components/SavedPlacesManager';
import type {
  LocationCandidate,
  SavedPlace,
  TimelineResponse,
} from '../types/conditions';
import type { LocationTarget } from '../types/profile';

interface PlacesViewProps {
  activeTarget: LocationTarget;
  savedPlaces: SavedPlace[];
  timeline: TimelineResponse | null;
  isTimelineLoading: boolean;
  gpsFallbackNotice?: string | null;
  onUseGeolocation: () => void;
  onExploreLocation: (candidate: LocationCandidate) => void;
  onSelectPlace: (place: SavedPlace) => void;
  onPlacesChanged: (places: SavedPlace[]) => void;
}

/**
 * Focused "Places" view with live GPS location card, non-destructive Explore
 * search, full inline Saved Places manager, and multi-place day timeline.
 */
export function PlacesView({
  activeTarget,
  savedPlaces,
  timeline,
  isTimelineLoading,
  gpsFallbackNotice = null,
  onUseGeolocation,
  onExploreLocation,
  onSelectPlace,
  onPlacesChanged,
}: PlacesViewProps): JSX.Element {
  const [exploreQuery, setExploreQuery] = useState<string>('');

  const activePlaceId =
    activeTarget.kind === 'saved_place' ? activeTarget.place.id : null;

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <MapPin aria-hidden="true" className="h-4 w-4 text-accent-text" />
          <h2 className="font-display text-xl font-bold tracking-tight text-ink">
            Places
          </h2>
        </div>
        <p className="mt-0.5 text-xs text-ink-muted">
          Pin Home, Office, School, or Gym and compare air quality across your day
        </p>
      </div>

      {gpsFallbackNotice !== null && gpsFallbackNotice !== '' && (
        <p
          role="status"
          className="flex items-center gap-2 rounded-2xl border border-sky-400/20 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-100"
        >
          <Info aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-sky-300" />
          <span>{gpsFallbackNotice}</span>
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section
          aria-labelledby="live-gps-heading"
          className="surface-card flex flex-col justify-between gap-4 rounded-3xl border border-white/[0.08] bg-slate-900/70 p-5 backdrop-blur-xl"
        >
          <div>
            <h3
              id="live-gps-heading"
              className="text-sm font-semibold text-white"
            >
              Live GPS location
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              {activeTarget.kind === 'live'
                ? `Active at ${
                    activeTarget.areaName !== null
                      ? `${activeTarget.areaName}, ${activeTarget.city}`
                      : activeTarget.city
                  }`
                : 'Check the nearest sensor and local wind around your current position.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onUseGeolocation}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-teal-400/40 bg-teal-400/15 px-4 py-2 text-xs font-semibold text-teal-200 transition hover:bg-teal-400/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 sm:w-auto"
          >
            <Crosshair aria-hidden="true" className="h-4 w-4" />
            <span>Refresh live location</span>
          </button>
        </section>

        <section
          aria-labelledby="explore-place-heading"
          className="surface-card flex flex-col justify-between gap-3 rounded-3xl border border-white/[0.08] bg-slate-900/70 p-5 backdrop-blur-xl"
        >
          <div>
            <div className="flex items-center gap-2">
              <Compass aria-hidden="true" className="h-4 w-4 text-teal-300" />
              <h3
                id="explore-place-heading"
                className="text-sm font-semibold text-white"
              >
                Explore any location
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Preview conditions anywhere without overwriting your saved Home
            </p>
          </div>

          <LocationAutocomplete
            id="places-view-explore-search"
            value={exploreQuery}
            onValueChange={setExploreQuery}
            onSelect={(cand) => {
              onExploreLocation(cand);
              setExploreQuery('');
            }}
            clearOnSelect
            placeholder="Search any city or area (e.g. Jaipur, Kochi)"
          />
        </section>
      </div>

      <PlaceTimelineCard
        savedPlaces={savedPlaces}
        timeline={timeline}
        isLoading={isTimelineLoading}
        activePlaceId={activePlaceId}
        onOpenPlacesModal={() => {
          const el = document.getElementById('place-autocomplete');
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          el?.focus();
        }}
        onSelectPlace={onSelectPlace}
      />

      <section
        aria-labelledby="manage-places-heading"
        className="surface-card rounded-3xl border border-white/[0.08] bg-slate-900/70 p-5 backdrop-blur-xl sm:p-6"
      >
        <div className="mb-4">
          <h3
            id="manage-places-heading"
            className="text-base font-bold text-white"
          >
            Saved places
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Tap any saved place to switch your active routine
          </p>
        </div>

        <SavedPlacesManager
          places={savedPlaces}
          activePlaceId={activePlaceId}
          onPlacesChanged={onPlacesChanged}
          onSelectPlace={onSelectPlace}
        />
      </section>
    </div>
  );
}
