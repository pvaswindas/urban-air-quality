import { useEffect, useState } from 'react';
import {
  createSavedPlace,
  reverseGeocode,
  saveAccountSetup,
} from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatRelationshipLabel } from '../lib/profile';
import type {
  AccountResponse,
  AgeGroupType,
  CommuteModeType,
  HealthConditionType,
  HouseholdMember,
  LanguageType,
  LivingSetupType,
  LocationCandidate,
  PersonaType,
  PetType,
  RelationshipType,
  SavedPlace,
  UserSetup,
} from '../types/conditions';
import type { UserProfile } from '../types/profile';
import { LocationAutocomplete } from './LocationAutocomplete';
import { RelationshipPicker } from './RelationshipPicker';

export interface ChosenLocation {
  lat: number;
  lon: number;
  city: string;
  areaName: string | null;
  admin1: string | null;
  source: 'gps' | 'search';
}

export interface WelcomeCompletionPayload {
  location: ChosenLocation;
  setup: UserSetup;
  accountResponse: AccountResponse | null;
  savedPlaces: SavedPlace[];
  persona: PersonaType;
  hasAirPurifier: boolean;
  displayName: string;
}

interface WelcomeFlowProps {
  initialLanguage: LanguageType;
  initialProfile: UserProfile;
  existingPlaces: SavedPlace[];
  onComplete: (payload: WelcomeCompletionPayload) => void;
}

type AudienceOptionId =
  | 'just_me'
  | 'partner'
  | 'family_kids'
  | 'parents_seniors'
  | 'kids_and_parents'
  | 'roommates';

const AUDIENCE_OPTIONS: readonly {
  id: AudienceOptionId;
  label: string;
  description: string;
  livingSetup: LivingSetupType;
}[] = [
  {
    id: 'just_me',
    label: 'Just me',
    description: 'Tailored to your personal daily schedule',
    livingSetup: 'alone',
  },
  {
    id: 'partner',
    label: 'With partner',
    description:
      'Husband, wife, girlfriend, or boyfriend — shared routines and indoor air tips for two',
    livingSetup: 'family',
  },
  {
    id: 'family_kids',
    label: 'Family with kids',
    description: 'Includes school-hour and outdoor play guidance',
    livingSetup: 'with_kids',
  },
  {
    id: 'parents_seniors',
    label: 'With parents / seniors',
    description: 'Extra sensitivity for older adults and cold mornings',
    livingSetup: 'with_elderly',
  },
  {
    id: 'kids_and_parents',
    label: 'Kids & parents (Joint family)',
    description: 'Balances child, senior, and working routines together',
    livingSetup: 'kids_and_parents',
  },
  {
    id: 'roommates',
    label: 'Roommates / PG / Hostel',
    description: 'Practical shared-space ventilation and commute advice',
    livingSetup: 'roommates',
  },
];

const PET_OPTIONS: readonly {
  value: PetType;
  label: string;
}[] = [
  { value: 'dog', label: 'Dogs' },
  { value: 'cat', label: 'Cats' },
  { value: 'bird', label: 'Birds' },
  { value: 'other', label: 'Other pets' },
];

const QUICK_CONDITIONS: readonly {
  value: HealthConditionType;
  label: string;
}[] = [
  { value: 'none', label: 'None' },
  { value: 'asthma', label: 'Asthma' },
  { value: 'allergies_sinusitis', label: 'Allergies / Sinusitis' },
  { value: 'sensitive_eyes', label: 'Dry / Sensitive eyes' },
  { value: 'heart_condition', label: 'Heart condition' },
  { value: 'pregnancy', label: 'Pregnancy' },
  { value: 'copd', label: 'COPD' },
];

function formatChosenPlace(loc: ChosenLocation): string {
  if (loc.areaName !== null && loc.areaName.trim() !== '') {
    return `${loc.areaName}, ${loc.city}`;
  }
  if (loc.admin1 !== null && loc.admin1.trim() !== '') {
    return `${loc.city}, ${loc.admin1}`;
  }
  return loc.city;
}

function inferPersona(
  livingSetup: LivingSetupType,
  members: HouseholdMember[],
): PersonaType {
  const allConditions = members.flatMap((m) => m.conditions);
  if (allConditions.includes('asthma') || allConditions.includes('copd')) {
    return 'asthma_respiratory';
  }
  if (livingSetup === 'with_elderly' || members.some((m) => m.age_group === 'senior')) {
    return 'elderly';
  }
  if (
    livingSetup === 'with_kids' ||
    livingSetup === 'kids_and_parents' ||
    members.some((m) => m.age_group === 'child' || m.age_group === 'infant')
  ) {
    return 'child';
  }
  return 'general';
}

/**
 * Dedicated 3-step full-viewport Welcome & Adaptive Onboarding flow.
 */
export function WelcomeFlow({
  initialLanguage,
  initialProfile,
  existingPlaces,
  onComplete,
}: WelcomeFlowProps): JSX.Element {
  const {
    isAuthEnabled,
    isAuthenticated,
    isAuthLoading,
    userDisplayName,
    authError,
    getAuthHeaders,
    signInWithGoogle,
  } = useAuth();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [chosenLocation, setChosenLocation] = useState<ChosenLocation | null>(
    null,
  );
  const [searchText, setSearchText] = useState<string>('');
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [locationNotice, setLocationNotice] = useState<string>('');

  // Step 3 adaptive household & routine state
  const [audience, setAudience] = useState<AudienceOptionId>('just_me');
  const [selectedPets, setSelectedPets] = useState<PetType[]>([]);
  const [members, setMembers] = useState<HouseholdMember[]>([]);
  const [memberName, setMemberName] = useState<string>('');
  const [memberRel, setMemberRel] = useState<RelationshipType>('child');
  const [memberAgeGroup, setMemberAgeGroup] = useState<AgeGroupType>('child');
  const [memberConditions, setMemberConditions] = useState<
    HealthConditionType[]
  >(['none']);
  const [commuteMode, setCommuteMode] = useState<CommuteModeType>('none');
  const [hasHepa, setHasHepa] = useState<boolean>(initialProfile.hasAirPurifier);
  const [hasMask, setHasMask] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string>('');

  // Advance automatically from Step 1 to Step 2 once Google sign-in succeeds
  // (if App.tsx did not already bypass onboarding for a returning user).
  useEffect(() => {
    if (isAuthenticated && step === 1) {
      setStep(2);
    }
  }, [isAuthenticated, step]);

  const handleAllowLiveLocation = (): void => {
    if (!('geolocation' in navigator)) {
      setLocationNotice(
        'Live location is unavailable in this browser. Search your city or neighborhood below instead.',
      );
      return;
    }

    setIsLocating(true);
    setLocationNotice('');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = Number(position.coords.latitude.toFixed(5));
        const lon = Number(position.coords.longitude.toFixed(5));
        void reverseGeocode(lat, lon)
          .then((rev) => {
            setChosenLocation({
              lat,
              lon,
              city: rev.city,
              areaName: rev.area_name,
              admin1: rev.admin1,
              source: 'gps',
            });
            setStep(3);
          })
          .catch(() => {
            setChosenLocation({
              lat,
              lon,
              city: 'Current Location',
              areaName: null,
              admin1: null,
              source: 'gps',
            });
            setStep(3);
          })
          .finally(() => {
            setIsLocating(false);
          });
      },
      () => {
        setIsLocating(false);
        setLocationNotice(
          'Location permission was not granted. Search your city or neighborhood below instead.',
        );
      },
      { timeout: 8000 },
    );
  };

  const handleSelectCandidate = (candidate: LocationCandidate): void => {
    setLocationNotice('');
    setChosenLocation({
      lat: candidate.lat,
      lon: candidate.lon,
      city: candidate.name,
      areaName: candidate.area_name,
      admin1: candidate.admin1,
      source: 'search',
    });
    setStep(3);
  };

  const toggleCondition = (cond: HealthConditionType): void => {
    if (cond === 'none') {
      setMemberConditions(['none']);
      return;
    }
    setMemberConditions((prev) => {
      const filtered = prev.filter((c) => c !== 'none');
      if (filtered.includes(cond)) {
        const next = filtered.filter((c) => c !== cond);
        return next.length > 0 ? next : ['none'];
      }
      return [...filtered, cond];
    });
  };

  const togglePet = (pet: PetType): void => {
    setSelectedPets((prev) =>
      prev.includes(pet) ? prev.filter((item) => item !== pet) : [...prev, pet],
    );
  };

  const handleAddMember = (): void => {
    const trimmed = memberName.trim();
    if (trimmed === '' || members.length >= 12) {
      return;
    }
    const nextMember: HouseholdMember = {
      id: `m-${Date.now()}`,
      name: trimmed.slice(0, 50),
      relationship: memberRel,
      age_group: memberAgeGroup,
      conditions: memberConditions,
      daily_role:
        memberAgeGroup === 'child' || memberAgeGroup === 'teen'
          ? 'school_student'
          : memberAgeGroup === 'senior'
            ? 'retired'
            : 'office_commuter',
    };
    setMembers((prev) => [...prev, nextMember]);
    setMemberName('');
    setMemberConditions(['none']);
  };

  const handleFinish = async (skipHousehold: boolean): Promise<void> => {
    if (chosenLocation === null) {
      setStep(2);
      return;
    }

    setIsSubmitting(true);
    setSubmitError('');

    const selectedAudience = AUDIENCE_OPTIONS.find((opt) => opt.id === audience);
    const livingSetup: LivingSetupType = skipHousehold
      ? 'alone'
      : (selectedAudience?.livingSetup ?? 'alone');
    const resolvedMembers =
      skipHousehold || audience === 'just_me' ? [] : members;
    const resolvedName =
      (userDisplayName ?? initialProfile.displayName).trim() || null;

    const setupPayload: UserSetup = {
      display_name: resolvedName,
      language: initialLanguage,
      members: resolvedMembers,
      home_gear: {
        indoor_devices: skipHousehold || !hasHepa ? [] : ['hepa_purifier'],
        personal_gear: skipHousehold || !hasMask ? [] : ['n95_ffp2_mask'],
        heating_cooking: [],
        custom_items: [],
      },
      lifestyle: {
        living_setup: livingSetup,
        pets: skipHousehold ? [] : selectedPets,
        work_mode: 'office',
        commute_mode: skipHousehold ? 'none' : commuteMode,
        wake_time: '07:00',
        sleep_time: '23:00',
        activities: [],
      },
      saved_places: existingPlaces,
    };

    try {
      const headers = await getAuthHeaders();
      let updatedPlaces = existingPlaces;

      if (!skipHousehold && existingPlaces.length === 0) {
        updatedPlaces = await createSavedPlace(headers, {
          label: 'Home',
          category: 'home',
          city: chosenLocation.city,
          area_name: chosenLocation.areaName,
          lat: chosenLocation.lat,
          lon: chosenLocation.lon,
          is_default: true,
        });
      }

      const accountResponse = await saveAccountSetup(headers, {
        ...setupPayload,
        saved_places: updatedPlaces,
      });

      onComplete({
        location: chosenLocation,
        setup: accountResponse.setup ?? {
          ...setupPayload,
          saved_places: updatedPlaces,
        },
        accountResponse,
        savedPlaces: updatedPlaces,
        persona: inferPersona(livingSetup, resolvedMembers),
        hasAirPurifier: !skipHousehold && hasHepa,
        displayName: resolvedName ?? '',
      });
    } catch (err: unknown) {
      if (skipHousehold) {
        onComplete({
          location: chosenLocation,
          setup: setupPayload,
          accountResponse: null,
          savedPlaces: existingPlaces,
          persona: 'general',
          hasAirPurifier: false,
          displayName: resolvedName ?? '',
        });
      } else {
        setSubmitError(
          err instanceof Error
            ? err.message
            : 'Could not save your setup. Please try again.',
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-flow-title"
      className="fixed inset-0 z-50 flex flex-col overflow-x-hidden overflow-y-auto bg-slate-950 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-teal-500/15 via-slate-950 to-slate-950 px-4 py-6 text-slate-100 sm:px-6 sm:py-8"
    >
      <div
        className={`mx-auto my-auto w-full rounded-3xl border border-white/[0.08] bg-slate-900/75 p-6 shadow-2xl backdrop-blur-xl sm:p-8 ${
          step === 3 ? 'max-w-4xl' : 'max-w-lg'
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-teal-400 to-emerald-500 text-xs font-bold text-slate-950 shadow-md shadow-teal-500/15"
            >
              VS
            </span>
            <span className="text-sm font-bold tracking-tight text-white">
              VayuSaathi
            </span>
          </div>

          <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-medium text-slate-300">
            Step {step} of 3
          </span>
        </div>

        <div
          aria-hidden="true"
          className="mt-4 grid grid-cols-3 gap-1.5"
        >
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className={`h-1 rounded-full transition-colors ${
                idx <= step ? 'bg-teal-400' : 'bg-white/10'
              }`}
            />
          ))}
        </div>

        {step === 1 && (
          <div className="mt-6 space-y-6">
            <div>
              <h1
                id="welcome-flow-title"
                className="text-2xl font-bold tracking-tight text-white sm:text-3xl"
              >
                Breathe smarter, every day
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                Calm, local air quality and winter health guidance tailored to
                your neighborhood and daily routine.
              </p>
            </div>

            <div className="space-y-3">
              <button
                type="button"
                disabled={!isAuthEnabled || isAuthLoading}
                onClick={() => void signInWithGoogle()}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-slate-950 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:bg-white/15 disabled:text-slate-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
              >
                Continue with Google
              </button>

              {!isAuthEnabled && !isAuthLoading && (
                <p className="text-center text-xs text-slate-400">
                  Google sign-in is unavailable in this preview. Continue as a
                  guest below.
                </p>
              )}

              {authError !== '' && (
                <p role="alert" className="text-center text-xs text-rose-300">
                  {authError}
                </p>
              )}

              <button
                type="button"
                onClick={() => setStep(2)}
                className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-white/15 bg-white/[0.04] px-4 py-3 text-sm font-semibold text-white transition hover:border-white/30 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
              >
                Continue as Guest
              </button>

              <p className="text-center text-xs leading-relaxed text-slate-400">
                Your setup stays on this device and can be synced to an account
                later.
              </p>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="mt-6 space-y-5">
            <div>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex min-h-[44px] items-center text-xs font-medium text-slate-400 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
              >
                Back
              </button>
              <h2
                id="welcome-flow-title"
                className="mt-1 text-xl font-bold tracking-tight text-white sm:text-2xl"
              >
                Set your location
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                Your exact area lets us check the nearest air sensor and local
                wind — not a rough city-wide average.
              </p>
            </div>

            <button
              type="button"
              onClick={handleAllowLiveLocation}
              disabled={isLocating}
              className="flex min-h-[44px] w-full items-center justify-center rounded-xl bg-teal-400 px-4 py-3 text-sm font-semibold text-slate-950 transition hover:bg-teal-300 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
            >
              {isLocating ? 'Checking your location...' : 'Allow live location'}
            </button>

            {locationNotice !== '' && (
              <p
                role="status"
                className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-100"
              >
                {locationNotice}
              </p>
            )}

            <div className="space-y-2 pt-1">
              <LocationAutocomplete
                id="welcome-location-search"
                label="Or search your city or neighborhood"
                labelClassName="block text-xs font-medium text-slate-300"
                placeholder="Type a city or area (e.g. Pune, Kochi)"
                value={searchText}
                onValueChange={setSearchText}
                onSelect={handleSelectCandidate}
              />
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="mt-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {chosenLocation !== null && (
                <span className="inline-flex items-center gap-2 rounded-full border border-teal-400/30 bg-teal-400/10 px-3 py-1 text-xs font-medium text-teal-200">
                  {formatChosenPlace(chosenLocation)}
                </span>
              )}
              <button
                type="button"
                onClick={() => setStep(2)}
                className="min-h-[44px] px-1 text-xs font-medium text-slate-400 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
              >
                Change location
              </button>
            </div>

            <div>
              <h2
                id="welcome-flow-title"
                className="text-xl font-bold tracking-tight text-white sm:text-2xl"
              >
                Who are you planning for?
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                Sharing your household and routine helps us time every outing
                and suggest practical trade-offs. Skip anytime and we&apos;ll
                tailor everything just for you.
              </p>
            </div>

            <div
              role="group"
              aria-label="Household options"
              className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3"
            >
              {AUDIENCE_OPTIONS.map((option) => {
                const selected = audience === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setAudience(option.id)}
                    className={`min-h-[44px] rounded-2xl border px-3.5 py-3 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 ${
                      selected
                        ? 'border-teal-400 bg-teal-400/15 text-white'
                        : 'border-white/10 bg-slate-950/60 text-slate-200 hover:border-white/25'
                    }`}
                  >
                    <p className="text-sm font-semibold">{option.label}</p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {option.description}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="space-y-2 rounded-2xl border border-white/10 bg-slate-950/50 px-3.5 py-3">
              <span className="block text-xs font-medium text-slate-300">
                Pets at home (optional)
              </span>
              <div
                role="group"
                aria-label="Pets at home"
                className="flex flex-wrap gap-2"
              >
                {PET_OPTIONS.map((pet) => {
                  const active = selectedPets.includes(pet.value);
                  return (
                    <button
                      key={pet.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => togglePet(pet.value)}
                      className={`min-h-[36px] rounded-full border px-3 py-1 text-xs font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 ${
                        active
                          ? 'border-teal-400 bg-teal-400/20 text-teal-200'
                          : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25'
                      }`}
                    >
                      {pet.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {audience !== 'just_me' && (
              <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-4 sm:p-5">
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  <div className="space-y-3 lg:col-span-7">
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Quick-add household member (optional)
                    </p>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="welcome-member-name"
                          className="block text-[11px] font-medium text-slate-300"
                        >
                          Name
                        </label>
                        <input
                          id="welcome-member-name"
                          type="text"
                          value={memberName}
                          onChange={(e) => setMemberName(e.target.value)}
                          placeholder="e.g. Ananya"
                          className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="welcome-member-age"
                          className="block text-[11px] font-medium text-slate-300"
                        >
                          Age group
                        </label>
                        <select
                          id="welcome-member-age"
                          value={memberAgeGroup}
                          onChange={(e) =>
                            setMemberAgeGroup(e.target.value as AgeGroupType)
                          }
                          className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
                        >
                          <option value="infant">Infant (0-2)</option>
                          <option value="child">Child (3-12)</option>
                          <option value="teen">Teen (13-17)</option>
                          <option value="adult">Adult (18-59)</option>
                          <option value="senior">Senior (60+)</option>
                        </select>
                      </div>
                    </div>

                    <RelationshipPicker
                      value={memberRel}
                      onChange={setMemberRel}
                      label="Relationship"
                    />
                  </div>

                  <div className="flex flex-col justify-between space-y-4 lg:col-span-5 lg:border-l lg:border-white/10 lg:pl-5">
                    <div className="space-y-3">
                      <div>
                        <span className="block text-[11px] font-medium text-slate-300">
                          Health sensitivities
                        </span>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {QUICK_CONDITIONS.map((cond) => {
                            const active = memberConditions.includes(cond.value);
                            return (
                              <button
                                key={cond.value}
                                type="button"
                                onClick={() => toggleCondition(cond.value)}
                                className={`min-h-[36px] rounded-full border px-3 py-1 text-xs font-medium transition ${
                                  active
                                    ? 'border-teal-400 bg-teal-400/20 text-teal-200'
                                    : 'border-white/10 text-slate-300 hover:border-white/25'
                                }`}
                              >
                                {cond.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={handleAddMember}
                        disabled={memberName.trim() === ''}
                        className="min-h-[44px] rounded-xl border border-teal-400/40 bg-teal-400/15 px-3.5 py-2 text-xs font-semibold text-teal-200 transition hover:bg-teal-400/25 disabled:opacity-40"
                      >
                        + Add member
                      </button>

                      {members.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {members.map((m) => (
                            <span
                              key={m.id}
                              className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-slate-200"
                            >
                              {m.name} ({formatRelationshipLabel(m.relationship)})
                              <button
                                type="button"
                                onClick={() =>
                                  setMembers((prev) =>
                                    prev.filter((item) => item.id !== m.id),
                                  )
                                }
                                aria-label={`Remove ${m.name}`}
                                className="text-slate-400 hover:text-rose-300"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2.5 border-t border-white/10 pt-3">
                      <div>
                        <label
                          htmlFor="welcome-commute"
                          className="block text-[11px] font-medium text-slate-300"
                        >
                          Typical commute
                        </label>
                        <select
                          id="welcome-commute"
                          value={commuteMode}
                          onChange={(e) =>
                            setCommuteMode(e.target.value as CommuteModeType)
                          }
                          className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-none"
                        >
                          <option value="none">None / minimal</option>
                          <option value="two_wheeler">Two-wheeler</option>
                          <option value="auto_rickshaw">
                            Auto-rickshaw / Open-air cab
                          </option>
                          <option value="car_ac">Car (AC)</option>
                          <option value="public_transit">Public transit</option>
                          <option value="walk_cycle">Walk / cycle</option>
                        </select>
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
                        <button
                          type="button"
                          aria-pressed={hasHepa}
                          onClick={() => setHasHepa((prev) => !prev)}
                          className={`min-h-[44px] rounded-xl border px-3 py-2 text-left text-xs font-medium transition ${
                            hasHepa
                              ? 'border-teal-400 bg-teal-400/15 text-teal-200'
                              : 'border-white/10 bg-slate-900 text-slate-300'
                          }`}
                        >
                          {hasHepa ? 'Using HEPA air purifier' : '+ HEPA air purifier at home'}
                        </button>
                        <button
                          type="button"
                          aria-pressed={hasMask}
                          onClick={() => setHasMask((prev) => !prev)}
                          className={`min-h-[44px] rounded-xl border px-3 py-2 text-left text-xs font-medium transition ${
                            hasMask
                              ? 'border-teal-400 bg-teal-400/15 text-teal-200'
                              : 'border-white/10 bg-slate-900 text-slate-300'
                          }`}
                        >
                          {hasMask ? 'Have N95 / FFP2 mask' : '+ N95 / FFP2 mask available'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {submitError !== '' && (
              <p role="alert" className="text-xs text-rose-300">
                {submitError}
              </p>
            )}

            <div className="flex flex-col-reverse gap-2.5 pt-2 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleFinish(true)}
                className="min-h-[44px] rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:bg-white/10 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
              >
                Skip for now
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleFinish(false)}
                className="min-h-[44px] rounded-xl bg-teal-400 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-teal-300 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
              >
                {isSubmitting ? 'Starting...' : 'Start my assistant'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
