import { type FormEvent, useState } from 'react';
import { Crosshair, Search, SlidersHorizontal } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { LANGUAGE_LABELS } from '../lib/profile';
import type {
  LanguageType,
  LocationCandidate,
  SavedPlace,
} from '../types/conditions';
import type { LocationTarget, UserProfile } from '../types/profile';
import { LocationAutocomplete } from './LocationAutocomplete';

interface TopBarProps {
  profile: UserProfile;
  savedPlaces: SavedPlace[];
  activeTarget: LocationTarget | null;
  isLoading: boolean;
  onExploreCity: (city: string) => void;
  onExploreLocation: (candidate: LocationCandidate) => void;
  onSelectSavedPlace: (place: SavedPlace) => void;
  onUseGeolocation: () => void;
  onOpenPlacesView: () => void;
  onChangeLanguage: (language: LanguageType) => void;
  onOpenProfile: () => void;
}

const LANGUAGES: readonly LanguageType[] = ['en', 'hi', 'hinglish'];

/**
 * Focused sticky top bar with live LocationAutocomplete, Near Me GPS trigger,
 * language switcher, saved-place quick pills, and account menu.
 */
export function TopBar({
  profile,
  savedPlaces,
  activeTarget,
  isLoading,
  onExploreCity,
  onExploreLocation,
  onSelectSavedPlace,
  onUseGeolocation,
  onOpenPlacesView,
  onChangeLanguage,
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
  const [geoError, setGeoError] = useState<string>('');
  const [showAccountMenu, setShowAccountMenu] = useState<boolean>(false);

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const trimmed = searchInput.trim();
    if (trimmed === '') {
      return;
    }
    setGeoError('');
    onExploreCity(trimmed);
    setSearchInput('');
  };

  const handleNearMe = (): void => {
    if (!('geolocation' in navigator)) {
      setGeoError('Geolocation is not supported by your browser.');
      return;
    }
    setGeoError('');
    onUseGeolocation();
  };

  const activePlaceId =
    activeTarget?.kind === 'saved_place' ? activeTarget.place.id : '';

  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-slate-950/80 backdrop-blur-xl">
      <div className="mx-auto max-w-5xl px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 md:hidden">
            <span
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-teal-400 to-emerald-500 text-xs font-bold text-slate-950 shadow-md shadow-teal-500/15"
            >
              VS
            </span>
            <h1 className="text-base font-bold tracking-tight text-white">
              VayuSaathi
            </h1>
          </div>

          <form
            onSubmit={handleSearchSubmit}
            className="order-3 flex w-full items-center gap-2 md:order-1 md:w-auto md:flex-1 md:max-w-md"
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
                  setGeoError('');
                  onExploreLocation(candidate);
                }}
                clearOnSelect
                placeholder="Search any city or neighborhood..."
                inputClassName="min-h-[40px] w-full rounded-xl border border-white/15 bg-white/[0.04] pl-8 pr-8 py-1.5 text-sm text-white placeholder:text-slate-400 focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-400/20"
              />
            </div>
            <button
              type="submit"
              disabled={isLoading || searchInput.trim() === ''}
              className="min-h-[40px] shrink-0 rounded-xl bg-teal-400 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-teal-300 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
            >
              Explore
            </button>
            <button
              type="button"
              onClick={handleNearMe}
              disabled={isLoading}
              title="Use your current GPS location"
              className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 ${
                activeTarget?.kind === 'live'
                  ? 'border-teal-400 bg-teal-400/20 text-teal-200'
                  : 'border-white/15 bg-white/[0.04] text-slate-200 hover:border-teal-400/50 hover:text-white'
              }`}
            >
              <Crosshair aria-hidden="true" className="h-3.5 w-3.5" />
              <span>Near me</span>
            </button>
          </form>

          <div className="order-2 flex items-center gap-2 md:order-2">
            <div
              role="group"
              aria-label="Select response language"
              className="inline-flex rounded-xl border border-white/[0.08] bg-white/[0.04] p-0.5"
            >
              {LANGUAGES.map((lang) => {
                const active = profile.language === lang;
                return (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => onChangeLanguage(lang)}
                    disabled={isLoading}
                    aria-pressed={active}
                    className={`min-h-[32px] rounded-lg px-2 py-1 text-xs font-medium transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 sm:px-2.5 ${
                      active
                        ? 'bg-teal-400 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {LANGUAGE_LABELS[lang]}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onOpenProfile}
              aria-label="Profile & preferences"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-white/25 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 md:hidden"
            >
              <SlidersHorizontal aria-hidden="true" className="h-3.5 w-3.5" />
            </button>

            {isAuthEnabled && !isAuthenticated && (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-950 transition-colors duration-200 hover:bg-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 sm:px-3 md:hidden"
              >
                Sign in with Google
              </button>
            )}

            {isAuthEnabled && isAuthenticated && (
              <div className="relative md:hidden">
                <button
                  type="button"
                  onClick={() => setShowAccountMenu((prev) => !prev)}
                  className="inline-flex min-h-[36px] items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-medium text-white hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
                >
                  {userPhotoUrl !== null ? (
                    <img
                      src={userPhotoUrl}
                      alt=""
                      className="h-5 w-5 rounded-full object-cover"
                    />
                  ) : (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-teal-400 text-[10px] font-bold text-slate-950">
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
                        void signOutUser();
                      }}
                      className="w-full rounded-lg px-3 py-1.5 text-left text-xs font-medium text-rose-300 hover:bg-white/10"
                    >
                      Sign out
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {savedPlaces.length > 0 && (
          <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-0.5">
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
              className="shrink-0 rounded-full border border-dashed border-white/20 px-3 py-1 text-xs font-medium text-teal-300 hover:border-teal-400 hover:bg-teal-400/10"
            >
              Manage places
            </button>
          </div>
        )}

        {geoError !== '' && (
          <p className="mt-1.5 text-xs text-rose-400">{geoError}</p>
        )}
      </div>
    </header>
  );
}
