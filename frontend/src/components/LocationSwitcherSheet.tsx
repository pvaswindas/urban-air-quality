import { type FormEvent, useState } from 'react';
import {
  ArrowRight,
  Crosshair,
  MapPin,
  Search,
  Star,
  X,
} from 'lucide-react';
import type { LocationCandidate, SavedPlace } from '../types/conditions';
import type { LocationTarget } from '../types/profile';
import { LocationAutocomplete } from './LocationAutocomplete';
import { PlaceCategoryIcon } from './PlaceCategoryIcon';

interface LocationSwitcherSheetProps {
  isOpen: boolean;
  savedPlaces: SavedPlace[];
  activeTarget: LocationTarget | null;
  isLoading: boolean;
  onClose: () => void;
  onExploreCity: (city: string) => void;
  onExploreLocation: (candidate: LocationCandidate) => void;
  onSelectSavedPlace: (place: SavedPlace) => void;
  onUseGeolocation: () => void;
  onOpenPlacesView: () => void;
}

/**
 * Mobile bottom-sheet Location Switcher with live city/area search,
 * 1-tap GPS trigger, and Saved Places quick selection.
 */
export function LocationSwitcherSheet({
  isOpen,
  savedPlaces,
  activeTarget,
  isLoading,
  onClose,
  onExploreCity,
  onExploreLocation,
  onSelectSavedPlace,
  onUseGeolocation,
  onOpenPlacesView,
}: LocationSwitcherSheetProps): JSX.Element | null {
  const [searchInput, setSearchInput] = useState<string>('');

  if (!isOpen) {
    return null;
  }

  const activePlaceId =
    activeTarget?.kind === 'saved_place' ? activeTarget.place.id : '';

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const trimmed = searchInput.trim();
    if (trimmed === '') {
      return;
    }
    setSearchInput('');
    onExploreCity(trimmed);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="location-switcher-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 backdrop-blur-sm"
    >
      <div className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border-t border-white/10 bg-slate-900 text-slate-100 shadow-2xl">
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-white/20" />
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <MapPin aria-hidden="true" className="h-4 w-4 text-teal-300" />
            <h2
              id="location-switcher-title"
              className="text-base font-bold text-white"
            >
              Switch location
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close location switcher"
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 pb-8">
          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <label htmlFor="sheet-city-search" className="sr-only">
              Search any city or neighborhood
            </label>
            <div className="relative min-w-0 flex-1">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              />
              <LocationAutocomplete
                id="sheet-city-search"
                value={searchInput}
                onValueChange={setSearchInput}
                onSelect={(candidate) => {
                  setSearchInput('');
                  onExploreLocation(candidate);
                  onClose();
                }}
                clearOnSelect
                placeholder="Search any city or neighborhood..."
                inputClassName="min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-950/80 pl-8 pr-8 py-2 text-sm text-white placeholder:text-slate-400 focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-400/20"
              />
            </div>
            <button
              type="submit"
              disabled={isLoading || searchInput.trim() === ''}
              className="min-h-[44px] shrink-0 rounded-xl bg-teal-400 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-teal-300 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Explore
            </button>
          </form>

          <button
            type="button"
            disabled={isLoading}
            onClick={() => {
              onUseGeolocation();
              onClose();
            }}
            className={`flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border px-4 py-2.5 text-xs font-semibold transition disabled:opacity-50 ${
              activeTarget?.kind === 'live'
                ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                : 'border-teal-400/35 bg-teal-500/10 text-teal-200 hover:bg-teal-500/20'
            }`}
          >
            <Crosshair aria-hidden="true" className="h-4 w-4" />
            <span>Use live GPS</span>
          </button>

          {savedPlaces.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Saved places
              </p>
              <div className="space-y-2">
                {savedPlaces.map((place) => {
                  const isSelected = activePlaceId === place.id;
                  return (
                    <button
                      key={place.id}
                      type="button"
                      disabled={isLoading}
                      onClick={() => {
                        onSelectSavedPlace(place);
                        onClose();
                      }}
                      className={`flex min-h-[48px] w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition ${
                        isSelected
                          ? 'border-teal-400/50 bg-teal-500/15'
                          : 'border-white/10 bg-slate-950/60 hover:border-white/20'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04]">
                          <PlaceCategoryIcon category={place.category} />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-semibold text-white">
                              {place.label}
                            </span>
                            {place.is_default && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-teal-400/35 bg-teal-500/15 px-2 py-0.5 text-[10px] font-semibold text-teal-200">
                                <Star aria-hidden="true" className="h-2.5 w-2.5" />
                                <span>Default</span>
                              </span>
                            )}
                          </div>
                          <p className="truncate text-xs text-slate-400">
                            {place.area_name !== null &&
                            place.area_name.trim() !== '' &&
                            place.area_name.trim().toLowerCase() !==
                              place.city.trim().toLowerCase()
                              ? `${place.area_name}, ${place.city}`
                              : place.city}
                          </p>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              onOpenPlacesView();
              onClose();
            }}
            className="flex min-h-[44px] w-full items-center justify-between rounded-2xl border border-dashed border-white/20 px-4 py-2.5 text-xs font-semibold text-teal-300 transition hover:border-teal-400 hover:bg-teal-400/10"
          >
            <span>Manage saved places</span>
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
