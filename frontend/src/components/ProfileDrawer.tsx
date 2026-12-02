import { useEffect, useState } from 'react';
import { useAuth } from '../lib/auth';
import {
  HEATING_LABELS,
  PERSONA_LABELS,
  SUGGESTED_ACTIVITIES,
} from '../lib/profile';
import type { IndoorHeatingType, PersonaType } from '../types/conditions';
import type { AppView, UserProfile } from '../types/profile';

interface ProfileDrawerProps {
  isOpen: boolean;
  profile: UserProfile;
  onClose: () => void;
  onSave: (updated: UserProfile) => void;
  onReset: () => void;
  onNavigate?: (view: AppView) => void;
}

/**
 * Slide-over drawer for editing user preferences, saved cities, and profile.
 */
export function ProfileDrawer({
  isOpen,
  profile,
  onClose,
  onSave,
  onReset,
  onNavigate,
}: ProfileDrawerProps): JSX.Element | null {
  const {
    isAuthEnabled,
    isAuthenticated,
    userDisplayName,
    signInWithGoogle,
    signOutUser,
  } = useAuth();
  const [draft, setDraft] = useState<UserProfile>(profile);
  const [newCity, setNewCity] = useState<string>('');
  const [newActivity, setNewActivity] = useState<string>('');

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

  const addSavedCity = (): void => {
    const trimmed = newCity.trim();
    if (
      trimmed === '' ||
      draft.savedCities.some((c) => c.toLowerCase() === trimmed.toLowerCase())
    ) {
      return;
    }
    setDraft((prev) => ({
      ...prev,
      savedCities: [...prev.savedCities, trimmed],
    }));
    setNewCity('');
  };

  const removeSavedCity = (city: string): void => {
    if (draft.savedCities.length <= 1) {
      return;
    }
    setDraft((prev) => ({
      ...prev,
      savedCities: prev.savedCities.filter((c) => c !== city),
    }));
  };

  const toggleActivity = (activity: string): void => {
    setDraft((prev) => {
      if (prev.activities.includes(activity)) {
        return {
          ...prev,
          activities: prev.activities.filter((a) => a !== activity),
        };
      }
      if (prev.activities.length >= 5) {
        return prev;
      }
      return { ...prev, activities: [...prev.activities, activity] };
    });
  };

  const addCustomActivity = (): void => {
    const trimmed = newActivity.trim();
    if (
      trimmed === '' ||
      draft.activities.includes(trimmed) ||
      draft.activities.length >= 5
    ) {
      return;
    }
    setDraft((prev) => ({
      ...prev,
      activities: [...prev.activities, trimmed],
    }));
    setNewActivity('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-stretch sm:justify-end"
    >
      <div className="flex max-h-[90vh] w-full flex-col rounded-t-3xl border-t border-line bg-card text-ink shadow-2xl sm:h-full sm:max-h-none sm:max-w-md sm:rounded-none sm:border-l sm:border-t-0">
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-line sm:hidden" />
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 id="drawer-title" className="font-display text-base font-bold text-ink">
            Profile &amp; preferences
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-line bg-elevated px-2.5 py-1 text-xs text-ink-muted hover:text-ink"
          >
            Close
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {isAuthEnabled && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-elevated/60 p-3.5">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-ink">
                  {isAuthenticated
                    ? (userDisplayName ?? 'Signed in')
                    : 'Guest mode'}
                </p>
                <p className="truncate text-[11px] text-ink-muted">
                  {isAuthenticated
                    ? 'Synced across your devices'
                    : 'Sign in to sync places and routines'}
                </p>
              </div>
              {isAuthenticated ? (
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="shrink-0 rounded-xl border border-rose-500/35 px-3 py-1.5 text-xs font-medium text-rose-500 hover:bg-rose-500/10"
                >
                  Sign out
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void signInWithGoogle()}
                  className="shrink-0 rounded-xl bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink hover:opacity-90"
                >
                  Sign in with Google
                </button>
              )}
            </div>
          )}

          <div>
            <label
              htmlFor="drawer-name"
              className="block text-xs font-medium text-ink-muted"
            >
              Display name
            </label>
            <input
              id="drawer-name"
              type="text"
              value={draft.displayName}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, displayName: e.target.value }))
              }
              placeholder="Optional"
              className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="drawer-home-city"
              className="block text-xs font-medium text-ink-muted"
            >
              Home city
            </label>
            <input
              id="drawer-home-city"
              type="text"
              value={draft.homeCity}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, homeCity: e.target.value }))
              }
              className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-ink-muted">
              Saved city pills
            </span>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {draft.savedCities.map((c) => (
                <span
                  key={c}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line bg-elevated px-2.5 py-1 text-xs text-ink"
                >
                  {c}
                  {draft.savedCities.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeSavedCity(c)}
                      aria-label={`Remove ${c}`}
                      className="text-ink-muted hover:text-rose-500"
                    >
                      ×
                    </button>
                  )}
                </span>
              ))}
            </div>
            <div className="mt-2 flex gap-2">
              <input
                type="text"
                value={newCity}
                onChange={(e) => setNewCity(e.target.value)}
                placeholder="Add city pill"
                className="w-full rounded-xl border border-line bg-surface px-3 py-1.5 text-xs text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none"
              />
              <button
                type="button"
                onClick={addSavedCity}
                className="rounded-xl border border-line bg-elevated px-3 py-1.5 text-xs font-medium text-ink hover:border-ink-muted/40"
              >
                Add
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="drawer-persona"
              className="block text-xs font-medium text-ink-muted"
            >
              Persona
            </label>
            <select
              id="drawer-persona"
              value={draft.persona}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  persona: e.target.value as PersonaType,
                }))
              }
              className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
            >
              {(Object.keys(PERSONA_LABELS) as PersonaType[]).map((key) => (
                <option key={key} value={key}>
                  {PERSONA_LABELS[key]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="block text-xs font-medium text-ink-muted">
              Daily activities (max 5)
            </span>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {Array.from(
                new Set([...SUGGESTED_ACTIVITIES, ...draft.activities]),
              ).map((act) => {
                const active = draft.activities.includes(act);
                return (
                  <button
                    key={act}
                    type="button"
                    onClick={() => toggleActivity(act)}
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium ${
                      active
                        ? 'border-accent bg-accent/15 text-accent-text'
                        : 'border-line bg-elevated text-ink-muted hover:text-ink'
                    }`}
                  >
                    {active ? '✓ ' : '+ '}
                    {act}
                  </button>
                );
              })}
            </div>
            <div className="mt-2 flex gap-2">
              <input
                type="text"
                value={newActivity}
                onChange={(e) => setNewActivity(e.target.value)}
                placeholder="Custom activity"
                className="w-full rounded-xl border border-line bg-surface px-3 py-1.5 text-xs text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none"
              />
              <button
                type="button"
                onClick={addCustomActivity}
                disabled={draft.activities.length >= 5}
                className="rounded-xl border border-line bg-elevated px-3 py-1.5 text-xs font-medium text-ink hover:border-ink-muted/40 disabled:opacity-40"
              >
                Add
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="drawer-heating"
              className="block text-xs font-medium text-ink-muted"
            >
              Indoor heating
            </label>
            <select
              id="drawer-heating"
              value={draft.indoorHeating}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  indoorHeating: e.target.value as IndoorHeatingType,
                }))
              }
              className="mt-1 w-full rounded-xl border border-line bg-surface px-2.5 py-2 text-xs text-ink focus:border-accent focus:outline-none"
            >
              {(Object.keys(HEATING_LABELS) as IndoorHeatingType[]).map(
                (key) => (
                  <option key={key} value={key}>
                    {HEATING_LABELS[key]}
                  </option>
                ),
              )}
            </select>
          </div>

          <label className="flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={draft.hasAirPurifier}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  hasAirPurifier: e.target.checked,
                }))
              }
              className="h-4 w-4 rounded border-line bg-surface accent-[var(--accent-bg)]"
            />
            Household has an ozone-free HEPA air purifier
          </label>

          {onNavigate !== undefined && (
            <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4 text-xs text-ink-muted">
              {(
                [
                  ['privacy', 'Privacy'],
                  ['terms', 'Terms'],
                  ['contact', 'Contact'],
                ] as const
              ).map(([viewKey, linkLabel]) => (
                <button
                  key={viewKey}
                  type="button"
                  onClick={() => {
                    onNavigate(viewKey);
                    onClose();
                  }}
                  className="font-medium transition hover:text-accent-text"
                >
                  {linkLabel}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-line px-5 py-4">
          <button
            type="button"
            onClick={onReset}
            className="text-xs font-medium text-rose-500 hover:underline"
          >
            Reset profile
          </button>
          <button
            type="button"
            onClick={() => onSave(draft)}
            className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:opacity-90"
          >
            Save &amp; refresh plan
          </button>
        </div>
      </div>
    </div>
  );
}
