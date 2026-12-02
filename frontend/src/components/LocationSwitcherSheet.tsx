import { type FormEvent, useEffect, useState } from 'react';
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
 * Unified responsive Location Search & Switcher overlay:
 * - Mobile (< md): 85dvh rounded bottom sheet with backdrop scrim.
 * - Desktop (md+): Centered modal dialog.
 * Supports Escape to close, pinned live GPS row, Saved Places with Default indicator,
 * and debounced city/area search.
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

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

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
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm md:items-center md:p-4"
    >
      <div className="flex h-[85dvh] max-h-[85dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-line bg-card text-ink shadow-2xl md:h-auto md:max-h-[80vh] md:max-w-lg md:rounded-3xl">
        <div
          aria-hidden="true"
          className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-ink-muted/30 md:hidden"
        />

        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div className="flex items-center gap-2">
            <MapPin aria-hidden="true" className="h-4 w-4 text-accent-text" />
            <h2
              id="location-switcher-title"
              className="font-display text-base font-bold text-ink"
            >
              Switch location
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close location switcher"
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl border border-line bg-elevated/70 text-ink-muted transition hover:bg-elevated hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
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
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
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
                autoFocus
                placeholder="Search any city or neighborhood..."
                inputClassName="min-h-[44px] w-full rounded-xl border border-line bg-elevated pl-8 pr-8 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
              />
            </div>
            <button
              type="submit"
              disabled={isLoading || searchInput.trim() === ''}
              className="min-h-[44px] shrink-0 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              Explore
            </button>
          </form>

          {/* Pinned Use My Live Location (GPS) row */}
          <button
            type="button"
            disabled={isLoading}
            onClick={() => {
              onUseGeolocation();
              onClose();
            }}
            className={`flex min-h-[48px] w-full items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-left text-xs font-semibold transition disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
              activeTarget?.kind === 'live'
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-500'
                : 'border-line bg-elevated/70 text-ink hover:border-accent/50 hover:bg-elevated'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent-text">
                <Crosshair aria-hidden="true" className="h-4 w-4" />
              </span>
              <span>
                <span className="block text-sm font-semibold text-ink">
                  Use My Live Location (GPS)
                </span>
                <span className="block text-[11px] font-normal text-ink-muted">
                  Detect nearest air sensor &amp; local wind
                </span>
              </span>
            </span>
            {activeTarget?.kind === 'live' && (
              <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-500">
                Active
              </span>
            )}
          </button>

          {savedPlaces.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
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
                      className={`flex min-h-[48px] w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                        isSelected
                          ? 'border-accent bg-accent/10'
                          : 'border-line bg-elevated/50 hover:border-accent/40 hover:bg-elevated'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line bg-card">
                          <PlaceCategoryIcon category={place.category} />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-semibold text-ink">
                              {place.label}
                            </span>
                            {place.is_default && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-accent/35 bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent-text">
                                <Star aria-hidden="true" className="h-2.5 w-2.5" />
                                <span>Default</span>
                              </span>
                            )}
                          </div>
                          <p className="truncate text-xs text-ink-muted">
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
            className="flex min-h-[44px] w-full items-center justify-between rounded-2xl border border-dashed border-line px-4 py-2.5 text-xs font-semibold text-accent-text transition hover:border-accent hover:bg-accent/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            <span>Manage saved places</span>
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
