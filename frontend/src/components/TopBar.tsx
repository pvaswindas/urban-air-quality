import { type FormEvent, useState } from 'react';
import { ChevronDown, Crosshair, Search, User } from 'lucide-react';
import { useAuth } from '../lib/auth';
import type { LocationCandidate, SavedPlace } from '../types/conditions';
import type { LocationTarget } from '../types/profile';
import { LocationAutocomplete } from './LocationAutocomplete';
import { LocationSwitcherSheet } from './LocationSwitcherSheet';

interface TopBarProps {
  displayName: string;
  savedPlaces: SavedPlace[];
  activeTarget: LocationTarget | null;
  isLoading: boolean;
  onExploreCity: (city: string) => void;
  onExploreLocation: (candidate: LocationCandidate) => void;
  onSelectSavedPlace: (place: SavedPlace) => void;
  onUseGeolocation: () => void;
  onOpenPlacesView: () => void;
  onOpenLanding: () => void;
  onOpenProfile: () => void;
}

function getMobilePillLabel(target: LocationTarget | null): string {
  if (target === null) {
    return 'Choose location';
  }
  if (target.kind === 'live') {
    const area = target.areaName?.trim() ?? '';
    if (area !== '' && area.toLowerCase() !== target.city.trim().toLowerCase()) {
      return `${area}, ${target.city}`;
    }
    return target.city;
  }
  if (target.kind === 'saved_place') {
    const area = target.place.area_name?.trim() ?? '';
    const city = target.place.city.trim();
    if (area !== '' && area.toLowerCase() !== city.toLowerCase()) {
      return `${area}, ${city}`;
    }
    if (target.place.label.trim().toLowerCase() !== city.toLowerCase()) {
      return `${target.place.label} · ${city}`;
    }
    return city;
  }
  return target.label;
}

function getStatusDotClass(target: LocationTarget | null): string {
  if (target?.kind === 'live') {
    return 'bg-emerald-400';
  }
  if (target?.kind === 'saved_place') {
    return 'bg-sky-400';
  }
  return 'bg-amber-400';
}

/**
 * Sticky single-row top bar:
 * - Mobile (< md): 52px bar with Location Pill + Account Avatar opening LocationSwitcherSheet.
 * - Desktop (>= md): Single row with live LocationAutocomplete, Near me, saved-place pills, and account trigger.
 */
export function TopBar({
  displayName,
  savedPlaces,
  activeTarget,
  isLoading,
  onExploreCity,
  onExploreLocation,
  onSelectSavedPlace,
  onUseGeolocation,
  onOpenPlacesView,
  onOpenLanding,
  onOpenProfile,
}: TopBarProps): JSX.Element {
  const {
    isAuthEnabled,
    isAuthenticated,
    userDisplayName,
    userPhotoUrl,
    signInWithGoogle,
    signOutUser,
  } = useAuth();
  const [searchInput, setSearchInput] = useState<string>('');
  const [showAccountMenu, setShowAccountMenu] = useState<boolean>(false);
  const [isSheetOpen, setIsSheetOpen] = useState<boolean>(false);

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const trimmed = searchInput.trim();
    if (trimmed === '') {
      return;
    }
    onExploreCity(trimmed);
    setSearchInput('');
  };

  const activePlaceId =
    activeTarget?.kind === 'saved_place' ? activeTarget.place.id : '';
  const pillLabel = getMobilePillLabel(activeTarget);
  const statusDotClass = getStatusDotClass(activeTarget);
  const avatarInitial = (userDisplayName ?? displayName).trim().charAt(0);

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-slate-950/85 backdrop-blur-xl">
        <div className="mx-auto max-w-5xl px-3.5 sm:px-4 lg:px-6">
          {/* Mobile (< md): compact single-row 52px header */}
          <div className="flex h-[52px] items-center justify-between gap-2 md:hidden">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <button
                type="button"
                onClick={onOpenLanding}
                aria-label="VayuSaathi overview"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-teal-400 to-emerald-500 text-[11px] font-bold text-slate-950 shadow-sm shadow-teal-500/15 transition hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
              >
                VS
              </button>
              <button
                type="button"
                data-testid="mobile-location-pill"
                aria-haspopup="dialog"
                aria-expanded={isSheetOpen}
                onClick={() => setIsSheetOpen(true)}
                className="inline-flex min-h-[38px] min-w-0 max-w-full items-center gap-1.5 rounded-full border border-white/[0.1] bg-white/[0.06] px-3 py-1.5 text-left text-xs font-medium text-white transition hover:border-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 shrink-0 rounded-full ${statusDotClass}`}
                />
                <span className="truncate">{pillLabel}</span>
                <ChevronDown
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0 text-slate-400"
                />
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenProfile}
              aria-label="Profile & preferences"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.06] text-slate-200 transition hover:border-white/25 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
            >
              {isAuthenticated && userPhotoUrl !== null ? (
                <img
                  src={userPhotoUrl}
                  alt=""
                  className="h-7 w-7 rounded-full object-cover"
                />
              ) : avatarInitial !== '' ? (
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-teal-400 text-xs font-bold text-slate-950">
                  {avatarInitial.toUpperCase()}
                </span>
              ) : (
                <User aria-hidden="true" className="h-4 w-4" />
              )}
            </button>
          </div>

          {/* Desktop (>= md): wraps cleanly on tablet (768px), single row on lg+ */}
          <div className="hidden flex-wrap items-center justify-between gap-2 py-2 md:flex lg:h-14 lg:flex-nowrap lg:gap-3 lg:py-0">
            <form
              onSubmit={handleSearchSubmit}
              className="flex min-w-0 flex-1 basis-[260px] items-center gap-1.5 lg:max-w-md lg:gap-2"
            >
              <label htmlFor="topbar-city-search" className="sr-only">
                Explore any city or neighborhood
              </label>
              <div className="relative min-w-0 flex-1">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                />
                <LocationAutocomplete
                  id="topbar-city-search"
                  value={searchInput}
                  onValueChange={setSearchInput}
                  onSelect={(candidate) => {
                    onExploreLocation(candidate);
                  }}
                  clearOnSelect
                  placeholder="Search any city or neighborhood..."
                  inputClassName="min-h-[38px] w-full min-w-0 rounded-xl border border-white/15 bg-white/[0.04] pl-8 pr-8 py-1.5 text-sm text-white placeholder:text-slate-400 focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-400/20"
                />
              </div>
              <button
                type="submit"
                disabled={isLoading || searchInput.trim() === ''}
                className="min-h-[38px] shrink-0 rounded-xl bg-teal-400 px-2.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-teal-300 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 lg:px-3"
              >
                Explore
              </button>
              <button
                type="button"
                onClick={onUseGeolocation}
                disabled={isLoading}
                title="Use your current GPS location"
                className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 ${
                  activeTarget?.kind === 'live'
                    ? 'border-teal-400 bg-teal-400/20 text-teal-200'
                    : 'border-white/15 bg-white/[0.04] text-slate-200 hover:border-teal-400/50 hover:text-white'
                }`}
              >
                <Crosshair aria-hidden="true" className="h-3.5 w-3.5" />
                <span className="whitespace-nowrap">Near me</span>
              </button>
            </form>

            {savedPlaces.length > 0 && (
              <div className="order-last flex w-full min-w-0 flex-wrap items-center gap-1.5 lg:order-none lg:w-auto lg:flex-1 lg:flex-nowrap lg:justify-end lg:overflow-x-auto lg:no-scrollbar">
                {savedPlaces.map((place) => {
                  const isSelected = activePlaceId === place.id;
                  return (
                    <button
                      key={place.id}
                      type="button"
                      onClick={() => onSelectSavedPlace(place)}
                      disabled={isLoading}
                      className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 ${
                        isSelected
                          ? 'border-teal-400 bg-teal-400/20 text-teal-200'
                          : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      {place.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={onOpenPlacesView}
                  className="shrink-0 whitespace-nowrap rounded-full border border-dashed border-white/20 px-3 py-1 text-xs font-medium text-teal-300 hover:border-teal-400 hover:bg-teal-400/10"
                >
                  Manage places
                </button>
              </div>
            )}

            <div className="flex shrink-0 items-center gap-1.5 lg:gap-2">
              {isAuthEnabled && !isAuthenticated && (
                <button
                  type="button"
                  onClick={() => void signInWithGoogle()}
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-950 transition-colors duration-200 hover:bg-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 lg:px-3"
                >
                  Sign in with Google
                </button>
              )}

              {isAuthEnabled && isAuthenticated ? (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowAccountMenu((prev) => !prev)}
                    aria-label="Account menu"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/5 text-xs font-medium text-white hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
                  >
                    {userPhotoUrl !== null ? (
                      <img
                        src={userPhotoUrl}
                        alt=""
                        className="h-7 w-7 rounded-full object-cover"
                      />
                    ) : (
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-teal-400 text-xs font-bold text-slate-950">
                        {(userDisplayName ?? 'U').charAt(0).toUpperCase()}
                      </span>
                    )}
                  </button>
                  {showAccountMenu && (
                    <div className="absolute right-0 mt-1.5 w-40 rounded-xl border border-white/15 bg-slate-900 p-1.5 shadow-xl">
                      <button
                        type="button"
                        onClick={() => {
                          setShowAccountMenu(false);
                          onOpenProfile();
                        }}
                        className="w-full rounded-lg px-3 py-1.5 text-left text-xs font-medium text-slate-200 hover:bg-white/10"
                      >
                        Preferences
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowAccountMenu(false);
                          void signOutUser();
                        }}
                        className="w-full rounded-lg px-3 py-1.5 text-left text-xs font-medium text-rose-300 hover:bg-white/10"
                      >
                        Sign out
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onOpenProfile}
                  aria-label="Profile & preferences"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-slate-200 transition hover:border-white/25 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
                >
                  {avatarInitial !== '' ? (
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-teal-400 text-xs font-bold text-slate-950">
                      {avatarInitial.toUpperCase()}
                    </span>
                  ) : (
                    <User aria-hidden="true" className="h-4 w-4" />
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      <LocationSwitcherSheet
        isOpen={isSheetOpen}
        savedPlaces={savedPlaces}
        activeTarget={activeTarget}
        isLoading={isLoading}
        onClose={() => setIsSheetOpen(false)}
        onExploreCity={onExploreCity}
        onExploreLocation={onExploreLocation}
        onSelectSavedPlace={onSelectSavedPlace}
        onUseGeolocation={onUseGeolocation}
        onOpenPlacesView={onOpenPlacesView}
      />
    </>
  );
}
