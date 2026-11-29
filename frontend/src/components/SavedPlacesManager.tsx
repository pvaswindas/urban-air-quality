import { type FormEvent, useState } from 'react';
import { Crosshair, Pencil, Star, Trash2 } from 'lucide-react';
import {
  createSavedPlace,
  deleteSavedPlace,
  reverseGeocode,
  updateSavedPlace,
} from '../lib/api';
import { useAuth } from '../lib/auth';
import type {
  LocationCandidate,
  PlaceCategoryType,
  SavedPlace,
} from '../types/conditions';
import { LocationAutocomplete } from './LocationAutocomplete';
import { PlaceCategoryIcon } from './PlaceCategoryIcon';

export const PLACE_CATEGORIES: ReadonlyArray<{
  value: PlaceCategoryType;
  label: string;
}> = [
  { value: 'home', label: 'Home' },
  { value: 'office', label: 'Office' },
  { value: 'gym', label: 'Gym' },
  { value: 'school', label: 'School' },
  { value: 'college_daycare', label: 'College / Daycare' },
  { value: 'park', label: 'Park' },
  { value: 'cafe', label: 'Cafe' },
  { value: 'mall', label: 'Mall' },
  { value: 'custom', label: 'Custom' },
];

interface SavedPlacesManagerProps {
  places: SavedPlace[];
  activePlaceId?: string | null;
  onPlacesChanged: (places: SavedPlace[]) => void;
  onSelectPlace: (place: SavedPlace) => void;
  onAfterSelect?: () => void;
}

/**
 * Reusable Saved Places list + create/edit form used in both PlacesView and PlacesModal.
 */
export function SavedPlacesManager({
  places,
  activePlaceId = null,
  onPlacesChanged,
  onSelectPlace,
  onAfterSelect,
}: SavedPlacesManagerProps): JSX.Element {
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
  const [isDefault, setIsDefault] = useState<boolean>(false);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [settingDefaultId, setSettingDefaultId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>('');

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
    setIsDefault(false);
    setSearchQuery('');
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
    setIsDefault(Boolean(place.is_default));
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
        is_default: editingId !== null ? isDefault : places.length === 0,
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

  const handleSetDefault = async (place: SavedPlace): Promise<void> => {
    setSettingDefaultId(place.id);
    setErrorMessage('');
    try {
      const headers = await getAuthHeaders();
      const updated = await updateSavedPlace(headers, place.id, {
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
      onPlacesChanged(updated);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not update default place.',
      );
    } finally {
      setSettingDefaultId(null);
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
    <div className="space-y-5">
      {places.length > 0 && (
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Your places ({places.length}/10)
          </h3>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {places.map((place) => {
              const isSelected = activePlaceId === place.id;
              const subtitle =
                place.area_name !== null &&
                place.area_name.trim() !== '' &&
                place.area_name.trim().toLowerCase() !==
                  place.city.trim().toLowerCase()
                  ? `${place.area_name}, ${place.city}`
                  : place.city;
              return (
                <div
                  key={place.id}
                  className={`flex flex-col gap-3 rounded-2xl border p-3.5 transition sm:flex-row sm:items-center sm:justify-between ${
                    isSelected
                      ? 'border-teal-400/45 bg-teal-500/10'
                      : 'border-white/10 bg-slate-950/60'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectPlace(place);
                      onAfterSelect?.();
                    }}
                    className="flex w-full min-w-0 items-center gap-3 text-left sm:flex-1"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04]">
                      <PlaceCategoryIcon category={place.category} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-sm font-semibold text-white">
                          {place.label}
                        </p>
                        {place.is_default && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-teal-400/35 bg-teal-500/15 px-2 py-0.5 text-[10px] font-semibold text-teal-200">
                            <Star aria-hidden="true" className="h-2.5 w-2.5" />
                            <span>Default</span>
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs text-slate-400">
                        {subtitle}
                      </p>
                    </div>
                  </button>
                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                    {!place.is_default && (
                      <button
                        type="button"
                        disabled={settingDefaultId === place.id}
                        onClick={() => void handleSetDefault(place)}
                        aria-label={`Set ${place.label} as default`}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-teal-400/30 bg-teal-500/10 px-2.5 py-1 text-[11px] font-medium text-teal-200 hover:bg-teal-500/20 disabled:opacity-50"
                      >
                        <Star aria-hidden="true" className="h-3 w-3" />
                        <span>Set as default</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => startEdit(place)}
                      aria-label={`Edit ${place.label}`}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-white/10"
                    >
                      <Pencil aria-hidden="true" className="h-3 w-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(place.id)}
                      aria-label={`Delete ${place.label}`}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-rose-500/30 px-2.5 py-1 text-[11px] text-rose-300 hover:bg-rose-500/20"
                    >
                      <Trash2 aria-hidden="true" className="h-3 w-3" />
                      <span>Delete</span>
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
        className="space-y-4 rounded-2xl border border-white/10 bg-slate-950/50 p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white">
            {editingId !== null ? 'Edit saved place' : 'Add a new place'}
          </h3>
          <button
            type="button"
            onClick={handleCaptureGps}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-teal-400/40 bg-teal-400/10 px-3 py-1 text-xs font-medium text-teal-200 hover:bg-teal-400/20"
          >
            <Crosshair aria-hidden="true" className="h-3.5 w-3.5" />
            <span>Use my current GPS location</span>
          </button>
        </div>

        <LocationAutocomplete
          id="place-autocomplete"
          label="Search neighborhood or city"
          placeholder="Type to search (e.g. Indiranagar, Hauz Khas)"
          value={searchQuery}
          onValueChange={setSearchQuery}
          onSelect={handlePickCandidate}
          clearOnSelect
          inputClassName="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 pr-8 text-sm text-white focus:border-teal-400 focus:outline-none"
        />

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
              className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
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
              className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
            >
              {PLACE_CATEGORIES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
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
              className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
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
              className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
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
              className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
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
              className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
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
              className="min-h-[40px] rounded-xl border border-white/15 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/10"
            >
              Cancel edit
            </button>
          )}
          <button
            type="submit"
            disabled={isSaving}
            className="min-h-[40px] rounded-xl bg-teal-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-teal-300 disabled:opacity-50"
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
  );
}
