import { useState } from 'react';
import {
  DEFAULT_SAVED_CITIES,
  HEATING_LABELS,
  LANGUAGE_LABELS,
  PERSONA_LABELS,
  SUGGESTED_ACTIVITIES,
} from '../lib/profile';
import type {
  IndoorHeatingType,
  LanguageType,
  PersonaType,
} from '../types/conditions';
import type { UserProfile } from '../types/profile';

interface OnboardingModalProps {
  initialProfile: UserProfile;
  onComplete: (profile: UserProfile) => void;
  onSkip: () => void;
}

/**
 * Skippable 2-step first-visit onboarding overlay to personalize VayuSaathi.
 */
export function OnboardingModal({
  initialProfile,
  onComplete,
  onSkip,
}: OnboardingModalProps): JSX.Element {
  const [step, setStep] = useState<1 | 2>(1);
  const [draft, setDraft] = useState<UserProfile>(initialProfile);
  const [customActivity, setCustomActivity] = useState<string>('');

  const toggleActivity = (activity: string): void => {
    setDraft((prev) => {
      const exists = prev.activities.includes(activity);
      if (exists) {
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
    const trimmed = customActivity.trim();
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
    setCustomActivity('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/80 p-0 backdrop-blur-md sm:items-center sm:p-4"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-white/[0.08] bg-slate-900 p-6 text-slate-100 shadow-2xl sm:rounded-2xl">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20 sm:hidden" />
        <div className="flex items-center justify-between">
          <span className="rounded-full bg-teal-400/15 px-3 py-1 text-xs font-semibold text-teal-300">
            Step {step} of 2
          </span>
          <button
            type="button"
            onClick={onSkip}
            className="text-xs font-medium text-slate-400 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
          >
            Skip for now
          </button>
        </div>

        <h2
          id="onboarding-title"
          className="mt-4 text-xl font-bold tracking-tight text-white"
        >
          Personalize your air &amp; winter safety plan
        </h2>
        <p className="mt-1 text-sm text-slate-400">
          Your preferences stay in your browser and tailor daily guidance.
        </p>

        {step === 1 ? (
          <div className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="onboard-name"
                className="block text-xs font-medium text-slate-300"
              >
                Your name (optional)
              </label>
              <input
                id="onboard-name"
                type="text"
                value={draft.displayName}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, displayName: e.target.value }))
                }
                placeholder="e.g. Aarav"
                className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="onboard-city"
                className="block text-xs font-medium text-slate-300"
              >
                Home city
              </label>
              <input
                id="onboard-city"
                type="text"
                value={draft.homeCity}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, homeCity: e.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {DEFAULT_SAVED_CITIES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, homeCity: c }))
                    }
                    className={`rounded-full border px-2.5 py-0.5 text-xs ${
                      draft.homeCity.toLowerCase() === c.toLowerCase()
                        ? 'border-teal-400 bg-teal-400/20 text-teal-200'
                        : 'border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="onboard-persona"
                className="block text-xs font-medium text-slate-300"
              >
                Who is this plan for?
              </label>
              <select
                id="onboard-persona"
                value={draft.persona}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    persona: e.target.value as PersonaType,
                  }))
                }
                className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
              >
                {(Object.keys(PERSONA_LABELS) as PersonaType[]).map((key) => (
                  <option key={key} value={key}>
                    {PERSONA_LABELS[key]}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="rounded-lg bg-teal-400 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-teal-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
              >
                Next: Routine &amp; home
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <div>
              <span className="block text-xs font-medium text-slate-300">
                Daily activities (up to 5)
              </span>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {SUGGESTED_ACTIVITIES.map((act) => {
                  const selected = draft.activities.includes(act);
                  return (
                    <button
                      key={act}
                      type="button"
                      onClick={() => toggleActivity(act)}
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                        selected
                          ? 'border-teal-400 bg-teal-400/20 text-teal-200'
                          : 'border-white/10 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      {selected ? '✓ ' : '+ '}
                      {act}
                    </button>
                  );
                })}
              </div>
              <div className="mt-2 flex gap-2">
                <input
                  type="text"
                  value={customActivity}
                  onChange={(e) => setCustomActivity(e.target.value)}
                  placeholder="Add custom activity"
                  className="w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-teal-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={addCustomActivity}
                  disabled={draft.activities.length >= 5}
                  className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10 disabled:opacity-40"
                >
                  Add
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="onboard-heating"
                  className="block text-xs font-medium text-slate-300"
                >
                  Indoor heating
                </label>
                <select
                  id="onboard-heating"
                  value={draft.indoorHeating}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      indoorHeating: e.target.value as IndoorHeatingType,
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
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

              <div>
                <label
                  htmlFor="onboard-lang"
                  className="block text-xs font-medium text-slate-300"
                >
                  Language
                </label>
                <select
                  id="onboard-lang"
                  value={draft.language}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      language: e.target.value as LanguageType,
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
                >
                  {(Object.keys(LANGUAGE_LABELS) as LanguageType[]).map(
                    (key) => (
                      <option key={key} value={key}>
                        {LANGUAGE_LABELS[key]}
                      </option>
                    ),
                  )}
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm text-slate-200">
              <input
                type="checkbox"
                checked={draft.hasAirPurifier}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    hasAirPurifier: e.target.checked,
                  }))
                }
                className="h-4 w-4 rounded border-white/20 bg-slate-950 text-teal-400"
              />
              Household has an ozone-free HEPA air purifier
            </label>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="text-xs font-medium text-slate-300 hover:text-white"
              >
                ← Back
              </button>
              <button
                type="button"
                onClick={() => onComplete(draft)}
                className="rounded-lg bg-teal-400 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-teal-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
              >
                Save &amp; view my plan
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
