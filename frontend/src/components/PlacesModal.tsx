import type { SavedPlace } from '../types/conditions';
import { SavedPlacesManager } from './SavedPlacesManager';

interface PlacesModalProps {
  isOpen: boolean;
  places: SavedPlace[];
  onClose: () => void;
  onPlacesChanged: (places: SavedPlace[]) => void;
  onSelectPlace: (place: SavedPlace) => void;
}

/**
 * Optional modal sheet wrapper around SavedPlacesManager.
 */
export function PlacesModal({
  isOpen,
  places,
  onClose,
  onPlacesChanged,
  onSelectPlace,
}: PlacesModalProps): JSX.Element | null {
  if (!isOpen) {
    return null;
  }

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
              Pin exact coordinates for Home, Office, Park, School, or frequent spots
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

        <div className="flex-1 overflow-y-auto p-5">
          <SavedPlacesManager
            places={places}
            onPlacesChanged={onPlacesChanged}
            onSelectPlace={onSelectPlace}
            onAfterSelect={onClose}
          />
        </div>
      </div>
    </div>
  );
}
