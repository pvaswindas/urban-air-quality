import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  MapPin,
  Navigation,
  Plus,
  Search,
  Star,
  Thermometer,
  Trash2,
  Wind,
} from 'lucide-react';
import {
  LocationAutocomplete,
  formatCandidateContext,
  formatCandidateLabel,
} from '../components/LocationAutocomplete';
import { PlaceCategoryIcon } from '../components/PlaceCategoryIcon';
import { PlaceTimelineCard } from '../components/PlaceTimelineCard';
import {
  createSavedPlace,
  deleteSavedPlace,
  searchLocations,
  updateSavedPlace,
} from '../lib/api';
import { useAuth } from '../lib/auth';
import { useDisplayPreferences } from '../lib/preferences';
import { format12HourRange } from '../lib/time';
import { getCpcbBandMeta } from '../lib/todayBriefing';
import type {
  ConditionsResponse,
  LocationCandidate,
  PlaceCategoryType,
  SavedPlace,
  TimelineResponse,
} from '../types/conditions';
import type { LocationTarget } from '../types/profile';

interface PlacesViewProps {
  activeTarget: LocationTarget;
  conditions: ConditionsResponse | null;
  savedPlaces: SavedPlace[];
  timeline: TimelineResponse | null;
  isTimelineLoading: boolean;
  gpsFallbackNotice: string | null;
  onUseGeolocation: () => void;
  onExploreLocation: (candidate: LocationCandidate) => void;
  onSelectPlace: (place: SavedPlace) => void;
  onOpenToday: () => void;
  onPlacesChanged: (places: SavedPlace[]) => void;
}

const CATEGORY_OPTIONS: Array<{ value: PlaceCategoryType; label: string }> = [
  { value: 'home', label: 'Home' },
  { value: 'office', label: 'Office' },
  { value: 'school', label: 'School' },
  { value: 'gym', label: 'Gym' },
  { value: 'park', label: 'Park' },
  { value: 'custom', label: 'Family / Custom' },
];

const POPULAR_CHECKS = ['Delhi', 'Mumbai', 'Bengaluru', 'Kolkata'];

function getStatusBarClass(naqi: number | undefined): string {
  if (naqi === undefined) {
    return 'bg-line';
  }
  if (naqi <= 50) return 'bg-emerald-500';
  if (naqi <= 100) return 'bg-lime-500';
  if (naqi <= 200) return 'bg-amber-500';
  if (naqi <= 300) return 'bg-orange-500';
  if (naqi <= 400) return 'bg-rose-500';
  return 'bg-red-600';
}

function getTypicalHoursForCategory(cat: PlaceCategoryType): {
  typical_start: string;
  typical_end: string;
} {
  if (cat === 'office' || cat === 'school') {
    return { typical_start: '09:30', typical_end: '18:30' };
  }
  if (cat === 'gym' || cat === 'park') {
    return { typical_start: '06:30', typical_end: '08:00' };
  }
  return { typical_start: '07:00', typical_end: '09:00' };
}

/**
 * Places hub for checking live GPS air quality, previewing/saving any city
 * instantaneously, and managing saved Home/Office/Family dashboards.
 */
export function PlacesView({
  activeTarget,
  conditions,
  savedPlaces,
  timeline,
  isTimelineLoading,
  gpsFallbackNotice,
  onUseGeolocation,
  onExploreLocation,
  onSelectPlace,
  onOpenToday,
  onPlacesChanged,
}: PlacesViewProps): JSX.Element {
  const { getAuthHeaders } = useAuth();
  const { formatTemp } = useDisplayPreferences();

  // Instant air check search state
  const [instantQuery, setInstantQuery] = useState<string>('');
  const [instantResults, setInstantResults] = useState<LocationCandidate[]>([]);
  const [isSearchingInstant, setIsSearchingInstant] = useState<boolean>(false);
  const [instantError, setInstantError] = useState<string>('');
  const [savingCandidateKey, setSavingCandidateKey] = useState<string | null>(
    null,
  );
  const [savedKeys, setSavedKeys] = useState<Record<string, boolean>>({});

  // Custom labeled place form state
  const [searchValue, setSearchValue] = useState<string>('');
  const [selectedCandidate, setSelectedCandidate] =
    useState<LocationCandidate | null>(null);
  const [labelInput, setLabelInput] = useState<string>('');
  const [categoryInput, setCategoryInput] = useState<PlaceCategoryType>('home');
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [busyPlaceId, setBusyPlaceId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<string>('');

  useEffect(() => {
    const trimmed = instantQuery.trim();
    if (trimmed.length < 2) {
      setInstantResults([]);
      setIsSearchingInstant(false);
      setInstantError('');
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setIsSearchingInstant(true);
      setInstantError('');
      searchLocations(trimmed, 6, controller.signal)
        .then((items) => {
          setInstantResults(items);
          setIsSearchingInstant(false);
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) {
            return;
          }
          setIsSearchingInstant(false);
          setInstantError(
            err instanceof Error ? err.message : 'Could not search cities.',
          );
        });
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [instantQuery]);

  const stopByPlaceId = useMemo(() => {
    const map = new Map<string, NonNullable<TimelineResponse['stops']>[number]>();
    for (const stop of timeline?.stops ?? []) {
      map.set(stop.place_id, stop);
    }
    return map;
  }, [timeline]);

  const isLiveActive = activeTarget.kind === 'live';
  const liveCityName = isLiveActive
    ? (conditions?.location.name ?? activeTarget.label)
    : null;
  const activeNaqi = conditions?.naqi.index;
  const activeBand =
    activeNaqi !== undefined ? getCpcbBandMeta(activeNaqi) : null;
  const bestWindow = conditions?.hourly_window.best_outdoor_window ?? null;

  const isCandidateAlreadySaved = (candidate: LocationCandidate): boolean => {
    const key = `${candidate.lat.toFixed(3)}:${candidate.lon.toFixed(3)}`;
    if (savedKeys[key]) {
      return true;
    }
    return savedPlaces.some(
      (p) =>
        Math.abs(p.lat - candidate.lat) < 0.02 &&
        Math.abs(p.lon - candidate.lon) < 0.02 &&
        p.city.toLowerCase() === candidate.name.toLowerCase(),
    );
  };

  const handleQuickSaveCandidate = async (
    candidate: LocationCandidate,
  ): Promise<void> => {
    const key = `${candidate.lat.toFixed(3)}:${candidate.lon.toFixed(3)}`;
    const quickLabel = candidate.area_name ?? candidate.name;
    setSavingCandidateKey(key);
    setErrorMessage('');
    try {
      const headers = await getAuthHeaders();
      const updatedList = await createSavedPlace(headers, {
        label: quickLabel,
        category: 'custom',
        city: candidate.name,
        area_name: candidate.area_name,
        lat: candidate.lat,
        lon: candidate.lon,
        typical_start: '09:00',
        typical_end: '18:00',
        is_default: savedPlaces.length === 0,
      });
      onPlacesChanged(updatedList);
      setSavedKeys((prev) => ({ ...prev, [key]: true }));
      setStatusMessage(`Saved "${quickLabel}" to your places.`);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not save place.',
      );
    } finally {
      setSavingCandidateKey(null);
    }
  };

  const handleCreateCustomPlace = async (
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> => {
    event.preventDefault();
    if (selectedCandidate === null) {
      setErrorMessage('Select a matching city from search before saving.');
      return;
    }
    const cleanLabel =
      labelInput.trim() !== ''
        ? labelInput.trim()
        : CATEGORY_OPTIONS.find((opt) => opt.value === categoryInput)?.label ??
          selectedCandidate.name;

    setIsBusy(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const headers = await getAuthHeaders();
      const hours = getTypicalHoursForCategory(categoryInput);
      const updatedList = await createSavedPlace(headers, {
        label: cleanLabel,
        category: categoryInput,
        city: selectedCandidate.name,
        area_name: selectedCandidate.area_name,
        lat: selectedCandidate.lat,
        lon: selectedCandidate.lon,
        typical_start: hours.typical_start,
        typical_end: hours.typical_end,
        is_default: savedPlaces.length === 0,
      });
      onPlacesChanged(updatedList);
      setSelectedCandidate(null);
      setSearchValue('');
      setLabelInput('');
      setStatusMessage(`Saved "${cleanLabel}".`);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not save this place.',
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleSetDefault = async (place: SavedPlace): Promise<void> => {
    setBusyPlaceId(place.id);
    setErrorMessage('');
    try {
      const headers = await getAuthHeaders();
      const updatedList = await updateSavedPlace(headers, place.id, {
        label: place.label,
        category: place.category,
        city: place.city,
        area_name: place.area_name,
        lat: place.lat,
        lon: place.lon,
        typical_start: place.typical_start,
        typical_end: place.typical_end,
        is_default: true,
      });
      onPlacesChanged(updatedList);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not set default place.',
      );
    } finally {
      setBusyPlaceId(null);
    }
  };

  const handleDeletePlace = async (place: SavedPlace): Promise<void> => {
    if (place.is_default) {
      return;
    }
    setBusyPlaceId(place.id);
    setErrorMessage('');
    try {
      const headers = await getAuthHeaders();
      const updatedList = await deleteSavedPlace(headers, place.id);
      onPlacesChanged(updatedList);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not delete place.',
      );
    } finally {
      setBusyPlaceId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Purpose Header */}
      <header className="space-y-1.5">
        <h1 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">
          Places
        </h1>
        <p className="max-w-2xl text-sm text-ink-muted">
          Check any city right now, or save Home, Office, and Family to switch
          your dashboard in one tap.
        </p>
      </header>

      {gpsFallbackNotice !== null && (
        <div
          role="status"
          className="status-badge-moderate flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-xs font-medium"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{gpsFallbackNotice}</span>
        </div>
      )}

      {/* Top Row: Live GPS Card + Instant Air Check Card */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Live Location (GPS) Card */}
        <section
          aria-labelledby="live-gps-heading"
          className="flex flex-col justify-between rounded-3xl border border-line bg-card p-5 sm:p-6 lg:col-span-5"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {isLiveActive ? (
                <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-3 py-1 text-[11px] font-bold tracking-wider text-emerald-500">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                  </span>
                  LIVE GPS ACTIVE
                </span>
              ) : (
                <span className="inline-flex items-center gap-2 rounded-full border border-line bg-elevated px-3 py-1 text-[11px] font-semibold tracking-wider text-ink-muted">
                  <Navigation className="h-3.5 w-3.5" />
                  LIVE GPS STANDBY
                </span>
              )}
              <button
                type="button"
                onClick={onUseGeolocation}
                className="text-xs font-semibold text-accent-text hover:underline"
              >
                {isLiveActive ? 'Refresh GPS' : 'Use Live GPS'}
              </button>
            </div>

            <div>
              <h2
                id="live-gps-heading"
                className="font-display text-lg font-bold text-ink sm:text-xl"
              >
                {isLiveActive
                  ? (liveCityName ?? 'Current Location')
                  : 'Track your current area'}
              </h2>
              <p className="mt-0.5 text-xs text-ink-muted">
                {isLiveActive
                  ? 'Live readings from your current browser coordinates'
                  : 'Currently viewing a saved or searched city. Turn on live GPS anytime.'}
              </p>
            </div>

            {conditions !== null && activeBand !== null ? (
              <div className="rounded-2xl border border-line bg-elevated/60 p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-2.5">
                    <span className="font-display text-4xl font-extrabold tracking-tight text-ink">
                      {activeNaqi}
                    </span>
                    <span className="text-xs font-medium text-ink-muted">
                      NAQI{!isLiveActive ? ` · ${conditions.location.name}` : ''}
                    </span>
                  </div>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${activeBand.badgeClass}`}
                  >
                    {activeBand.label}
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
                  <span className="inline-flex items-center gap-1">
                    <Thermometer className="h-3.5 w-3.5 text-accent-text" />
                    {formatTemp(conditions.weather.temp_c)}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Wind className="h-3.5 w-3.5 text-accent-text" />
                    {Math.round(conditions.weather.wind_kph ?? 0)} km/h wind
                  </span>
                  {bestWindow !== null && (
                    <span className="text-ink">
                      Cleanest:{' '}
                      <strong className="font-semibold">
                        {format12HourRange(
                          bestWindow.start_time,
                          bestWindow.end_time,
                        )}
                      </strong>
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-line bg-elevated/50 p-4 text-xs text-ink-muted">
                Tap &ldquo;Use Live GPS&rdquo; to read air quality for your
                current coordinates.
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={onOpenToday}
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2.5 text-xs font-semibold text-accent-ink transition hover:opacity-90"
            >
              Open Today View
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            {!isLiveActive && (
              <button
                type="button"
                onClick={onUseGeolocation}
                className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-elevated px-3.5 py-2.5 text-xs font-semibold text-ink transition hover:border-ink-muted/50"
              >
                <Navigation className="h-3.5 w-3.5 text-accent-text" />
                Switch to Live GPS
              </button>
            )}
          </div>
        </section>

        {/* Instant Air Check Card */}
        <section
          aria-labelledby="instant-air-check-heading"
          className="flex flex-col justify-between rounded-3xl border border-line bg-card p-5 sm:p-6 lg:col-span-7"
        >
          <div className="space-y-4">
            <div>
              <h2
                id="instant-air-check-heading"
                className="font-display text-lg font-bold text-ink"
              >
                Instant air check
              </h2>
              <p className="mt-0.5 text-xs text-ink-muted">
                Preview live air anywhere without changing your saved places, or
                save a city in one tap.
              </p>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                id="instant-place-search"
                type="search"
                value={instantQuery}
                onChange={(e) => setInstantQuery(e.target.value)}
                placeholder="Search any city or neighborhood to check live air..."
                className="w-full rounded-2xl border border-line bg-surface py-3 pl-10 pr-4 text-sm text-ink placeholder:text-ink-muted/75 focus:border-accent focus:outline-none"
              />
            </div>

            {instantError !== '' && (
              <p role="alert" className="text-xs text-rose-500">
                {instantError}
              </p>
            )}

            {instantQuery.trim().length >= 2 ? (
              <div className="space-y-2">
                {isSearchingInstant ? (
                  <div className="rounded-2xl border border-line bg-elevated/50 px-4 py-3 text-xs text-ink-muted">
                    Searching cities...
                  </div>
                ) : instantResults.length === 0 ? (
                  <div className="rounded-2xl border border-line bg-elevated/50 px-4 py-3 text-xs text-ink-muted">
                    No matching locations found for &ldquo;{instantQuery}&rdquo;.
                  </div>
                ) : (
                  <ul
                    aria-label="Instant air check results"
                    className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-elevated/40"
                  >
                    {instantResults.map((cand, idx) => {
                      const candKey = `${cand.lat.toFixed(3)}:${cand.lon.toFixed(3)}`;
                      const saved = isCandidateAlreadySaved(cand);
                      const isSavingThis = savingCandidateKey === candKey;
                      const context = formatCandidateContext(cand);
                      return (
                        <li
                          key={`${candKey}-${idx}`}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-ink">
                              {cand.name}
                            </p>
                            {context !== '' && (
                              <p className="truncate text-xs text-ink-muted">
                                {context}
                              </p>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onExploreLocation(cand)}
                              className="rounded-xl border border-line bg-card px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-accent/50 hover:text-accent-text"
                            >
                              Preview
                            </button>
                            <button
                              type="button"
                              disabled={saved || isSavingThis}
                              onClick={() => void handleQuickSaveCandidate(cand)}
                              className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                                saved
                                  ? 'border border-emerald-500/35 bg-emerald-500/15 text-emerald-500'
                                  : 'bg-accent text-accent-ink hover:opacity-90 disabled:opacity-50'
                              }`}
                            >
                              {saved ? (
                                <>
                                  <Check className="h-3.5 w-3.5" />
                                  Saved
                                </>
                              ) : isSavingThis ? (
                                'Saving...'
                              ) : (
                                <>
                                  <Plus className="h-3.5 w-3.5" />
                                  Save
                                </>
                              )}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ) : (
              <div className="space-y-2 pt-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  Quick city checks
                </p>
                <div className="flex flex-wrap gap-2">
                  {POPULAR_CHECKS.map((city) => (
                    <button
                      key={city}
                      type="button"
                      onClick={() => setInstantQuery(city)}
                      className="rounded-full border border-line bg-elevated px-3 py-1.5 text-xs font-medium text-ink-muted transition hover:border-accent/40 hover:text-ink"
                    >
                      {city}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Saved Places Grid + Add Custom Labeled Place */}
      <section
        aria-labelledby="manage-places-heading"
        className="space-y-4 rounded-3xl border border-line bg-card p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2
              id="manage-places-heading"
              className="font-display text-sm font-bold uppercase tracking-wider text-ink sm:text-base"
            >
              SAVED PLACES ({savedPlaces.length})
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Your Default place is used automatically if Live GPS is off.
            </p>
          </div>
        </div>

        {savedPlaces.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line bg-elevated/40 p-6 text-center text-sm text-ink-muted">
            No saved places yet. Use Instant air check above or add a labeled
            place below (Home, Office, School, or Parents&apos; Home).
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            {savedPlaces.map((place) => {
              const stop = stopByPlaceId.get(place.id);
              const isSelected =
                activeTarget.kind === 'saved_place' &&
                activeTarget.place.id === place.id;
              const livePlaceNaqi =
                stop?.naqi ?? (isSelected ? conditions?.naqi.index : undefined);
              const band =
                livePlaceNaqi !== undefined
                  ? getCpcbBandMeta(livePlaceNaqi)
                  : null;
              const takeaway =
                stop?.guidance ??
                `Open Today View to inspect hourly windows for ${place.city}.`;
              const rowBusy = busyPlaceId === place.id;

              return (
                <article
                  key={place.id}
                  data-testid={`saved-place-card-${place.id}`}
                  className={`flex flex-col justify-between overflow-hidden rounded-3xl border bg-elevated/50 transition ${
                    isSelected
                      ? 'border-accent/60 shadow-sm'
                      : 'border-line hover:border-ink-muted/40'
                  }`}
                >
                  {/* Top semantic status bar */}
                  <div
                    className={`h-1.5 w-full ${getStatusBarClass(livePlaceNaqi)}`}
                  />

                  <div className="flex flex-1 flex-col justify-between space-y-4 p-5">
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <PlaceCategoryIcon
                              category={place.category}
                              className="h-4 w-4 shrink-0 text-accent-text"
                            />
                            <h3 className="truncate font-display text-base font-bold text-ink">
                              {place.label}
                            </h3>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-ink-muted">
                            {place.area_name &&
                            place.area_name.toLowerCase() !==
                              place.city.toLowerCase()
                              ? `${place.area_name}, ${place.city}`
                              : place.city}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {place.is_default ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent-text">
                              <Star className="h-3 w-3 fill-current" />
                              Default
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={rowBusy}
                              aria-label={`Set ${place.label} as default`}
                              title="Set as Default fallback place"
                              onClick={() => void handleSetDefault(place)}
                              className="rounded-lg border border-line bg-card p-1.5 text-ink-muted transition hover:border-accent/40 hover:text-accent-text disabled:opacity-40"
                            >
                              <Star className="h-3.5 w-3.5" />
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={place.is_default || rowBusy}
                            aria-label={`Delete ${place.label}`}
                            title={
                              place.is_default
                                ? 'Set another place as Default before deleting'
                                : `Delete ${place.label}`
                            }
                            onClick={() => void handleDeletePlace(place)}
                            className="rounded-lg border border-line bg-card p-1.5 text-ink-muted transition hover:border-rose-500/40 hover:text-rose-500 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {livePlaceNaqi !== undefined && band !== null ? (
                        <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-2xl border border-line bg-card px-3.5 py-2.5">
                          <div className="flex items-baseline gap-1.5">
                            <span className="font-display text-2xl font-extrabold text-ink">
                              {livePlaceNaqi}
                            </span>
                            <span className="text-[11px] text-ink-muted">
                              NAQI
                            </span>
                          </div>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${band.badgeClass}`}
                          >
                            {band.label}
                          </span>
                        </div>
                      ) : (
                        <div className="rounded-2xl border border-line bg-card px-3.5 py-2.5 text-xs text-ink-muted">
                          Tap View Dashboard to load live NAQI
                        </div>
                      )}

                      <p className="line-clamp-2 text-xs leading-relaxed text-ink-muted">
                        {takeaway}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectPlace(place)}
                      className={`inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                        isSelected
                          ? 'bg-accent text-accent-ink'
                          : 'border border-line bg-card text-ink hover:border-accent/50 hover:text-accent-text'
                      }`}
                    >
                      <MapPin className="h-3.5 w-3.5" />
                      View Dashboard
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Custom Labeled Place Builder */}
        <form
          onSubmit={(e) => void handleCreateCustomPlace(e)}
          className="mt-4 space-y-3 rounded-2xl border border-line bg-elevated/40 p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-ink">
                Add a labeled place
              </h3>
              <p className="text-xs text-ink-muted">
                Label Home, Office, School, or Family so your Day Plan adapts by
                stop.
              </p>
            </div>
            {selectedCandidate !== null && (
              <span className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-500">
                Selected: {formatCandidateLabel(selectedCandidate)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="md:col-span-5">
              <LocationAutocomplete
                id="place-autocomplete"
                label="Search city or neighborhood"
                labelClassName="block text-xs font-medium text-ink-muted"
                placeholder="Search any city (e.g. Mumbai, Pune)"
                value={searchValue}
                onValueChange={(next) => {
                  setSearchValue(next);
                  if (
                    selectedCandidate !== null &&
                    next !== formatCandidateLabel(selectedCandidate)
                  ) {
                    setSelectedCandidate(null);
                  }
                }}
                onSelect={(cand) => {
                  setSelectedCandidate(cand);
                  setSearchValue(formatCandidateLabel(cand));
                  if (labelInput.trim() === '') {
                    setLabelInput(cand.area_name ?? cand.name);
                  }
                }}
                inputClassName="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none"
              />
            </div>

            <div className="md:col-span-3">
              <label
                htmlFor="place-label"
                className="block text-xs font-medium text-ink-muted"
              >
                Place label
              </label>
              <input
                id="place-label"
                type="text"
                value={labelInput}
                onChange={(e) => setLabelInput(e.target.value)}
                placeholder="e.g. Home, Office"
                className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none"
              />
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="place-category"
                className="block text-xs font-medium text-ink-muted"
              >
                Category
              </label>
              <select
                id="place-category"
                value={categoryInput}
                onChange={(e) =>
                  setCategoryInput(e.target.value as PlaceCategoryType)
                }
                className="mt-1 w-full rounded-xl border border-line bg-surface px-2.5 py-2 text-sm text-ink focus:border-accent focus:outline-none"
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end md:col-span-2">
              <button
                type="submit"
                disabled={isBusy}
                className="w-full rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink transition hover:opacity-90 disabled:opacity-50"
              >
                {isBusy ? 'Saving...' : 'Save place'}
              </button>
            </div>
          </div>

          {errorMessage !== '' && (
            <p role="alert" className="text-xs text-rose-500">
              {errorMessage}
            </p>
          )}
          {statusMessage !== '' && (
            <p role="status" className="text-xs text-emerald-500">
              {statusMessage}
            </p>
          )}
        </form>
      </section>

      {/* Multi-stop timeline across saved places */}
      <PlaceTimelineCard
        savedPlaces={savedPlaces}
        timeline={timeline}
        isLoading={isTimelineLoading}
        activePlaceId={
          activeTarget.kind === 'saved_place' ? activeTarget.place.id : null
        }
        onOpenPlacesModal={() => {
          document
            .getElementById('place-autocomplete')
            ?.focus({ preventScroll: false });
        }}
        onSelectPlace={onSelectPlace}
      />
    </div>
  );
}
