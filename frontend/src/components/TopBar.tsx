import { type FormEvent, useState } from 'react';
import { useAuth } from '../lib/auth';
import { LANGUAGE_LABELS, PERSONA_LABELS } from '../lib/profile';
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
  onOpenPlacesModal: () => void;
  onOpenSetupModal: () => void;
  onChangeLanguage: (language: LanguageType) => void;
  onOpenProfile: () => void;
}

const LANGUAGES: readonly LanguageType[] = ['en', 'hi', 'hinglish'];

/**
 * Sticky translucent glass navigation bar with live location autocomplete,
 * Live Location, Saved Places pills, language switcher, and account controls.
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
  onOpenPlacesModal,
  onOpenSetupModal,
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

  const activeExploreLower =
    activeTarget?.kind === 'explore' ? activeTarget.city.toLowerCase() : '';
  const activePlaceId =
    activeTarget?.kind === 'saved_place' ? activeTarget.place.id : '';

  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-slate-950/80 backdrop-blur-xl">
      <div className="mx-auto max-w-6xl px-4 py-3 sm:px-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-teal-400 to-emerald-500 text-sm font-bold text-slate-950 shadow-md shadow-teal-500/15"
            >
              VS
            </span>
            <div>
              <h1 className="text-base font-bold tracking-tight text-white sm:text-lg">
                VayuSaathi
              </h1>
              <p className="hidden text-[11px] text-slate-400 sm:block">
                Air &amp; winter health companion
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label="Select response language"
              className="inline-flex rounded-lg border border-white/[0.08] bg-white/[0.04] p-0.5"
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
                    className={`rounded-md px-2 py-1 text-xs font-medium transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 sm:px-2.5 ${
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
              onClick={onOpenSetupModal}
              className="hidden items-center gap-1.5 rounded-lg border border-teal-400/30 bg-teal-500/10 px-3 py-1.5 text-xs font-semibold text-teal-200 transition-colors duration-200 hover:bg-teal-500/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 md:inline-flex"
            >
              My Setup
            </button>

            <button
              type="button"
              onClick={onOpenProfile}
              className="hidden items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-100 transition-colors duration-200 hover:border-white/25 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 md:inline-flex"
            >
              <span className="max-w-[100px] truncate font-semibold">
                {profile.displayName.trim() !== ''
                  ? profile.displayName
                  : 'Profile'}
              </span>
              <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-teal-300">
                {PERSONA_LABELS[profile.persona].split(' ')[0]}
              </span>
            </button>

            {isAuthEnabled && !isAuthenticated && (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-950 transition-colors duration-200 hover:bg-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 sm:px-3"
              >
                Sign in with Google
              </button>
            )}

            {isAuthEnabled && isAuthenticated && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowAccountMenu((prev) => !prev)}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-medium text-white hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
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
                  <span className="hidden max-w-[90px] truncate sm:inline">
                    {userDisplayName ?? 'Account'}
                  </span>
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

        <div className="mt-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <form
            onSubmit={handleSearchSubmit}
            className="flex flex-1 items-center gap-2 sm:max-w-md"
          >
            <label htmlFor="topbar-city-search" className="sr-only">
              Explore any city or neighborhood
            </label>
            <div className="min-w-0 flex-1">
              <LocationAutocomplete
                id="topbar-city-search"
                value={searchInput}
                onValueChange={setSearchInput}
                onSelect={(candidate) => {
                  setGeoError('');
                  onExploreLocation(candidate);
                }}
                clearOnSelect
                placeholder="Search city or neighborhood..."
                inputClassName="min-h-[40px] w-full rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 pr-8 text-sm text-white placeholder:text-slate-400 focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-400/20"
              />
            </div>
            <button
              type="submit"
              disabled={isLoading || searchInput.trim() === ''}
              className="min-h-[40px] shrink-0 rounded-lg bg-teal-400 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-teal-300 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
            >
              Explore
            </button>
            <button
              type="button"
              onClick={handleNearMe}
              disabled={isLoading}
              title="Use your current GPS location"
              className={`min-h-[40px] shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 ${
                activeTarget?.kind === 'live'
                  ? 'border-teal-400 bg-teal-400/20 text-teal-200'
                  : 'border-white/15 bg-white/5 text-slate-200 hover:border-teal-400/50 hover:text-white'
              }`}
            >
              Near me
            </button>
          </form>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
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
                      : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/25 hover:text-white'
                  }`}
                >
                  {place.label}
                </button>
              );
            })}

            {savedPlaces.length === 0 &&
              profile.savedCities.map((savedCity) => {
                const isSelected =
                  activeExploreLower === savedCity.toLowerCase();
                return (
                  <button
                    key={savedCity}
                    type="button"
                    onClick={() => onExploreCity(savedCity)}
                    disabled={isLoading}
                    className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 ${
                      isSelected
                        ? 'border-teal-400 bg-teal-400/20 text-teal-200'
                        : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/25 hover:text-white'
                    }`}
                  >
                    {savedCity}
                  </button>
                );
              })}

            <button
              type="button"
              onClick={onOpenPlacesModal}
              className="shrink-0 rounded-full border border-dashed border-white/25 px-3 py-1 text-xs font-medium text-teal-300 hover:border-teal-400 hover:bg-teal-400/10"
            >
              + Places
            </button>
          </div>
        </div>

        {geoError !== '' && (
          <p className="mt-1.5 text-xs text-rose-400">{geoError}</p>
        )}
      </div>
    </header>
  );
}
