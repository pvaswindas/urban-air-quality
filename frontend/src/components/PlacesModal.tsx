import { type FormEvent, useEffect, useState } from 'react';
import {
  createSavedPlace,
  deleteSavedPlace,
  reverseGeocode,
  searchLocations,
  updateSavedPlace,
} from '../lib/api';
import { useAuth } from '../lib/auth';
import type {
  LocationCandidate,
  PlaceCategoryType,
  SavedPlace,
} from '../types/conditions';

interface PlacesModalProps {
  isOpen: boolean;
  places: SavedPlace[];
  onClose: () => void;
  onPlacesChanged: (places: SavedPlace[]) => void;
  onSelectPlace: (place: SavedPlace) => void;
}

const CATEGORY_META: Record<
  PlaceCategoryType,
  { label: string; icon: string }
> = {
  home: { label: 'Home', icon: '🏠' },
  office: { label: 'Office', icon: '🏢' },
  gym: { label: 'Gym', icon: '🏋️' },
  school: { label: 'School', icon: '🎒' },
  cafe: { label: 'Cafe', icon: '☕' },
  mall: { label: 'Mall', icon: '🛍️' },
  custom: { label: 'Custom', icon: '📍' },
};

/**
 * Modal for managing Saved Places with debounced autocomplete search,
 * 1-tap GPS pin capture, and optional typical visiting hours.
 */
export function PlacesModal({
  isOpen,
  places,
  onClose,
  onPlacesChanged,
  onSelectPlace,
}: PlacesModalProps): JSX.Element | null {
  const { getAuthHeaders } = useAuth();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [label, setLabel] = useState<string>('');
  const [category, setCategory] = useState<PlaceCategoryType>('home');
  const [city, setCity] = useState<string>('');
  const [areaName, setAreaName] = useState<string>('');
  const [lat, setLat] = useState<string>('');
  const [lon, setLon] = useState<string>('');
  const [typicalStart, setTypicalStart] = useState<string>('');
  const [typicalEnd, setTypicalEnd] = useState<string>('');

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [candidates, setCandidates] = useState<LocationCandidate[]>([]);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!isOpen || trimmed.length < 2) {
      setCandidates([]);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setIsSearching(true);
      void searchLocations(trimmed, 5, controller.signal)
        .then((res) => {
          if (!controller.signal.aborted) {
            setCandidates(res);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setCandidates([]);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setIsSearching(false);
          }
        });
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, searchQuery]);

  if (!isOpen) {
    return null;
  }

  const resetForm = (): void => {
    setEditingId(null);
    setLabel('');
    setCategory('home');
    setCity('');
    setAreaName('');
    setLat('');
    setLon('');
    setTypicalStart('');
    setTypicalEnd('');
    setSearchQuery('');
    setCandidates([]);
    setErrorMessage('');
  };

  const startEdit = (place: SavedPlace): void => {
    setEditingId(place.id);
    setLabel(place.label);
    setCategory(place.category);
    setCity(place.city);
    setAreaName(place.area_name ?? '');
    setLat(String(place.lat));
    setLon(String(place.lon));
    setTypicalStart(place.typical_start ?? '');
    setTypicalEnd(place.typical_end ?? '');
    setErrorMessage('');
  };

  const handlePickCandidate = (candidate: LocationCandidate): void => {
    setCity(candidate.name);
    setAreaName(candidate.area_name ?? candidate.admin1 ?? '');
    setLat(String(candidate.lat));
    setLon(String(candidate.lon));
    if (label.trim() === '') {
      setLabel(candidate.name);
    }
    setSearchQuery('');
    setCandidates([]);
  };

  const handleCaptureGps = (): void => {
    if (!('geolocation' in navigator)) {
      setErrorMessage('Geolocation is not supported in this browser.');
      return;
    }
    setErrorMessage('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(5));
        const nextLon = Number(pos.coords.longitude.toFixed(5));
        setLat(String(nextLat));
        setLon(String(nextLon));
        void reverseGeocode(nextLat, nextLon)
          .then((rev) => {
            setCity(rev.city);
            setAreaName(rev.area_name ?? '');
            if (label.trim() === '') {
              setLabel(rev.area_name ?? rev.city);
            }
          })
          .catch(() => {
            setCity('Current Location');
          });
      },
      () => {
        setErrorMessage('Could not access GPS location. Try searching instead.');
      },
      { timeout: 8000 },
    );
  };

  const handleSubmit = async (
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> => {
    event.preventDefault();
    const parsedLat = Number(lat);
    const parsedLon = Number(lon);
    if (
      label.trim() === '' ||
      city.trim() === '' ||
      Number.isNaN(parsedLat) ||
      Number.isNaN(parsedLon)
    ) {
      setErrorMessage(
        'Select a place from search or capture GPS coordinates first.',
      );
      return;
    }

    setIsSaving(true);
    setErrorMessage('');
    try {
      const headers = await getAuthHeaders();
      const payload = {
        label: label.trim(),
        category,
        city: city.trim(),
        area_name: areaName.trim() !== '' ? areaName.trim() : null,
        lat: parsedLat,
        lon: parsedLon,
        typical_start: typicalStart.trim() !== '' ? typicalStart.trim() : null,
        typical_end: typicalEnd.trim() !== '' ? typicalEnd.trim() : null,
      };
      const updated =
        editingId !== null
          ? await updateSavedPlace(headers, editingId, payload)
          : await createSavedPlace(headers, payload);
      onPlacesChanged(updated);
      resetForm();
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not save place.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (placeId: string): Promise<void> => {
    setErrorMessage('');
    try {
      const headers = await getAuthHeaders();
      const updated = await deleteSavedPlace(headers, placeId);
      onPlacesChanged(updated);
      if (editingId === placeId) {
        resetForm();
      }
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not delete place.',
      );
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="places-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/80 p-0 backdrop-blur-md sm:items-center sm:p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-white/[0.08] bg-slate-900 text-slate-100 shadow-2xl sm:rounded-2xl">
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-white/20 sm:hidden" />
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div>
            <h2
              id="places-modal-title"
              className="text-base font-bold text-white"
            >
              Saved places
            </h2>
            <p className="text-xs text-slate-400">
              Pin exact coordinates for Home, Office, Gym, or frequent spots
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/15 px-3 py-1 text-xs text-slate-300 hover:bg-white/10 hover:text-white"
          >
            Close
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {places.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Your places ({places.length}/10)
              </h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {places.map((place) => {
                  const meta = CATEGORY_META[place.category];
                  return (
                    <div
                      key={place.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/60 p-3"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectPlace(place);
                          onClose();
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-sm font-semibold text-white">
                          <span aria-hidden="true" className="mr-1.5">
                            {meta.icon}
                          </span>
                          {place.label}
                        </p>
                        <p className="truncate text-xs text-slate-400">
                          {place.area_name !== null
                            ? `${place.area_name}, ${place.city}`
                            : place.city}
                        </p>
                      </button>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => startEdit(place)}
                          className="rounded-md border border-white/10 px-2 py-1 text-[11px] text-slate-300 hover:bg-white/10"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(place.id)}
                          className="rounded-md border border-rose-500/30 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/20"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="space-y-3 rounded-xl border border-white/10 bg-slate-950/50 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-white">
                {editingId !== null ? 'Edit saved place' : 'Add a new place'}
              </h3>
              <button
                type="button"
                onClick={handleCaptureGps}
                className="rounded-lg border border-teal-400/40 bg-teal-400/10 px-2.5 py-1 text-xs font-medium text-teal-200 hover:bg-teal-400/20"
              >
                Use my current GPS location
              </button>
            </div>

            <div className="relative">
              <label
                htmlFor="place-autocomplete"
                className="block text-xs font-medium text-slate-300"
              >
                Search neighborhood or city
              </label>
              <input
                id="place-autocomplete"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Type to search (e.g. Indiranagar, Hauz Khas)"
                className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
              />
              {isSearching && (
                <p className="mt-1 text-[11px] text-slate-400">Searching...</p>
              )}
              {candidates.length > 0 && (
                <ul className="mt-1 max-h-40 overflow-y-auto rounded-lg border border-white/15 bg-slate-900 p-1 shadow-xl">
                  {candidates.map((cand) => (
                    <li key={`${cand.name}-${cand.lat}-${cand.lon}`}>
                      <button
                        type="button"
                        onClick={() => handlePickCandidate(cand)}
                        className="w-full rounded-md px-3 py-1.5 text-left text-xs text-slate-200 hover:bg-white/10"
                      >
                        <span className="font-semibold text-white">
                          {cand.name}
                        </span>
                        {cand.area_name !== null ? ` · ${cand.area_name}` : ''}
                        {cand.admin1 !== null ? `, ${cand.admin1}` : ''}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="place-label"
                  className="block text-xs font-medium text-slate-300"
                >
                  Label
                </label>
                <input
                  id="place-label"
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. Home, Office"
                  className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="place-category"
                  className="block text-xs font-medium text-slate-300"
                >
                  Category
                </label>
                <select
                  id="place-category"
                  value={category}
                  onChange={(e) =>
                    setCategory(e.target.value as PlaceCategoryType)
                  }
                  className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
                >
                  {(Object.keys(CATEGORY_META) as PlaceCategoryType[]).map(
                    (key) => (
                      <option key={key} value={key}>
                        {CATEGORY_META[key].icon} {CATEGORY_META[key].label}
                      </option>
                    ),
                  )}
                </select>
              </div>

              <div>
                <label
                  htmlFor="place-city"
                  className="block text-xs font-medium text-slate-300"
                >
                  City
                </label>
                <input
                  id="place-city"
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Resolved city"
                  className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="place-area"
                  className="block text-xs font-medium text-slate-300"
                >
                  Area / locality (optional)
                </label>
                <input
                  id="place-area"
                  type="text"
                  value={areaName}
                  onChange={(e) => setAreaName(e.target.value)}
                  placeholder="Neighborhood"
                  className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="place-start"
                  className="block text-xs font-medium text-slate-300"
                >
                  Typical arrival (optional)
                </label>
                <input
                  id="place-start"
                  type="time"
                  value={typicalStart}
                  onChange={(e) => setTypicalStart(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="place-end"
                  className="block text-xs font-medium text-slate-300"
                >
                  Typical departure (optional)
                </label>
                <input
                  id="place-end"
                  type="time"
                  value={typicalEnd}
                  onChange={(e) => setTypicalEnd(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
                />
              </div>
            </div>

            {errorMessage !== '' && (
              <p className="text-xs text-rose-400">{errorMessage}</p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              {editingId !== null && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/10"
                >
                  Cancel edit
                </button>
              )}
              <button
                type="submit"
                disabled={isSaving}
                className="rounded-lg bg-teal-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-teal-300 disabled:opacity-50"
              >
                {isSaving
                  ? 'Saving...'
                  : editingId !== null
                    ? 'Update place'
                    : 'Save place'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
