import { useEffect, useState } from 'react';
import {
  LogIn,
  LogOut,
  SlidersHorizontal,
  UserPlus,
  Users,
} from 'lucide-react';
import { ExposureMemoryCard } from '../components/ExposureMemoryCard';
import { fetchAccountMe, saveAccountSetup } from '../lib/api';
import { useAuth } from '../lib/auth';
import { LANGUAGE_LABELS } from '../lib/profile';
import { format12HourTime } from '../lib/time';
import type {
  AccountResponse,
  AgeGroupType,
  CommuteModeType,
  ConditionsResponse,
  DailyRoleType,
  HealthConditionType,
  HeatingCookingType,
  HouseholdMember,
  IndoorDeviceType,
  LanguageType,
  LifestyleActivity,
  LivingSetupType,
  MemberCommuteType,
  MemberRoutine,
  MemoryResponse,
  PersonalGearType,
  PetType,
  RelationshipType,
  RoutineDayType,
  SavedPlace,
  UserSetup,
  WorkModeType,
} from '../types/conditions';
import type { UserProfile } from '../types/profile';

type HouseholdTab = 'people' | 'gear' | 'lifestyle' | 'checkin';

interface HouseholdViewProps {
  initialSetup: UserSetup | null;
  savedPlaces: SavedPlace[];
  profile: UserProfile;
  conditions: ConditionsResponse;
  memory: MemoryResponse | null;
  userId: string;
  isSoloMode: boolean;
  onSavedSetup: (account: AccountResponse) => void;
  onCheckInSuccess: (updated: MemoryResponse) => void;
  onChangeLanguage: (language: LanguageType) => void;
  onOpenProfileDrawer: () => void;
}

const INDOOR_DEVICE_OPTIONS: readonly {
  value: IndoorDeviceType;
  label: string;
}[] = [
  { value: 'hepa_purifier', label: 'HEPA Air Purifier' },
  { value: 'ac_pm25_filter', label: 'AC with PM2.5 Filter' },
  { value: 'standard_split_ac', label: 'Standard Split AC (no PM2.5 filter)' },
  { value: 'desert_air_cooler', label: 'Desert / Evaporative Air Cooler' },
  { value: 'kitchen_chimney_exhaust', label: 'Kitchen Chimney / Exhaust' },
  { value: 'cross_ventilation', label: 'Cross-Ventilation' },
  { value: 'humidifier', label: 'Humidifier' },
  { value: 'dehumidifier', label: 'Dehumidifier' },
  { value: 'indoor_aqi_monitor', label: 'Indoor AQI Monitor' },
];

const PERSONAL_GEAR_OPTIONS: readonly {
  value: PersonalGearType;
  label: string;
}[] = [
  { value: 'n95_ffp2_mask', label: 'N95 / FFP2 Mask' },
  { value: 'n99_respirator', label: 'N99 Respirator' },
  { value: 'cloth_surgical_mask', label: 'Cloth / Surgical Mask' },
  { value: 'car_hepa_filter', label: 'Car Cabin HEPA Filter' },
  { value: 'two_wheeler_helmet', label: 'Two-Wheeler Helmet' },
];

const HEATING_COOKING_OPTIONS: readonly {
  value: HeatingCookingType;
  label: string;
}[] = [
  { value: 'lpg_png_stove', label: 'LPG / PNG Stove' },
  { value: 'induction', label: 'Induction' },
  { value: 'electric_heater', label: 'Electric Heater' },
  { value: 'gas_geyser', label: 'Gas Geyser' },
  { value: 'angithi_charcoal', label: 'Charcoal Angithi' },
  { value: 'wood_stove', label: 'Wood Stove' },
  { value: 'incense_mosquito_coil', label: 'Incense / Mosquito Coils' },
];

const CONDITION_OPTIONS: readonly {
  value: HealthConditionType;
  label: string;
}[] = [
  { value: 'none', label: 'None' },
  { value: 'asthma', label: 'Asthma' },
  { value: 'copd', label: 'COPD' },
  { value: 'allergies_sinusitis', label: 'Allergies / Sinusitis' },
  { value: 'sensitive_eyes', label: 'Dry / Sensitive eyes (or contacts)' },
  { value: 'heart_condition', label: 'Heart condition' },
  { value: 'pregnancy', label: 'Pregnancy' },
  { value: 'migraines', label: 'Migraines' },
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

const LANGUAGES: readonly LanguageType[] = ['en', 'hi', 'hinglish'];

function createEmptySetup(
  displayName: string,
  language: LanguageType,
  savedPlaces: SavedPlace[],
): UserSetup {
  return {
    display_name: displayName.trim() !== '' ? displayName.trim() : null,
    language,
    members: [],
    home_gear: {
      indoor_devices: [],
      personal_gear: [],
      heating_cooking: [],
      custom_items: [],
    },
    lifestyle: {
      living_setup: 'alone',
      pets: [],
      work_mode: 'office',
      commute_mode: 'none',
      wake_time: '07:00',
      sleep_time: '23:00',
      activities: [],
    },
    saved_places: savedPlaces,
  };
}

function inferLivingSetupOnMemberAdd(
  current: LivingSetupType,
  rel: RelationshipType,
  ageGroup: AgeGroupType,
): LivingSetupType {
  if (current !== 'alone') {
    return current;
  }
  if (rel === 'child' || ageGroup === 'child' || ageGroup === 'infant') {
    return 'with_kids';
  }
  if (rel === 'parent' || rel === 'elderly' || ageGroup === 'senior') {
    return 'with_elderly';
  }
  if (rel === 'roommate') {
    return 'roommates';
  }
  if (rel !== 'self') {
    return 'family';
  }
  return current;
}

/**
 * Focused adaptive "My Setup" / "Household" view with segmented inline tabs
 * for People & Living, Home & Gear, Lifestyle & Activities, and 7-Day Check-In.
 */
export function HouseholdView({
  initialSetup,
  savedPlaces,
  profile,
  conditions,
  memory,
  userId,
  isSoloMode,
  onSavedSetup,
  onCheckInSuccess,
  onChangeLanguage,
  onOpenProfileDrawer,
}: HouseholdViewProps): JSX.Element {
  const {
    isAuthEnabled,
    isAuthenticated,
    userDisplayName,
    signInWithGoogle,
    signOutUser,
    getAuthHeaders,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<HouseholdTab>('people');
  const [draft, setDraft] = useState<UserSetup>(() =>
    initialSetup ??
    createEmptySetup(profile.displayName, profile.language, savedPlaces),
  );
  const [showFamilyForm, setShowFamilyForm] = useState<boolean>(!isSoloMode);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveNotice, setSaveNotice] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');

  const [memberName, setMemberName] = useState<string>('');
  const [memberRel, setMemberRel] = useState<RelationshipType>('child');
  const [memberAgeGroup, setMemberAgeGroup] = useState<AgeGroupType>('child');
  const [memberConditions, setMemberConditions] = useState<
    HealthConditionType[]
  >(['none']);
  const [memberRole, setMemberRole] = useState<DailyRoleType>('school_student');
  const [memberCommute, setMemberCommute] =
    useState<MemberCommuteType>('none');
  const [memberOpenTransit, setMemberOpenTransit] = useState<boolean>(false);

  const [routineMemberId, setRoutineMemberId] = useState<string | null>(null);
  const [routineName, setRoutineName] = useState<string>('');
  const [routineDayType, setRoutineDayType] =
    useState<RoutineDayType>('weekday');
  const [routineTime, setRoutineTime] = useState<string>('16:00');
  const [routineIntensity, setRoutineIntensity] = useState<
    'low' | 'moderate' | 'high'
  >('moderate');
  const [routineOutdoor, setRoutineOutdoor] = useState<boolean>(true);

  const [customGearInput, setCustomGearInput] = useState<string>('');

  const [actName, setActName] = useState<string>('');
  const [actTime, setActTime] = useState<string>('07:00');
  const [actDuration, setActDuration] = useState<number>(30);
  const [actIntensity, setActIntensity] = useState<'low' | 'moderate' | 'high'>(
    'moderate',
  );
  const [actOutdoor, setActOutdoor] = useState<boolean>(true);

  useEffect(() => {
    const controller = new AbortController();
    void getAuthHeaders()
      .then((headers) => fetchAccountMe(headers, controller.signal))
      .then((account) => {
        if (!controller.signal.aborted && account.setup !== null) {
          setDraft(account.setup);
          if (
            account.setup.lifestyle.living_setup !== 'alone' ||
            account.setup.members.length > 0
          ) {
            setShowFamilyForm(true);
          }
        }
      })
      .catch(() => {
        // Keep initialSetup if fetch fails.
      });
    return () => {
      controller.abort();
    };
  }, [getAuthHeaders]);

  const toggleMemberCondition = (cond: HealthConditionType): void => {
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

  const handleAddMember = (): void => {
    const trimmed = memberName.trim();
    if (trimmed === '' || draft.members.length >= 12) {
      return;
    }
    const nextMember: HouseholdMember = {
      id: `m-${Date.now()}`,
      name: trimmed.slice(0, 50),
      relationship: memberRel,
      age_group: memberAgeGroup,
      conditions: memberConditions,
      daily_role: memberRole,
      commute_mode: memberCommute,
      open_to_public_transit: memberOpenTransit,
      routines: [],
    };
    setDraft((prev) => ({
      ...prev,
      members: [...prev.members, nextMember],
      lifestyle: {
        ...prev.lifestyle,
        living_setup: inferLivingSetupOnMemberAdd(
          prev.lifestyle.living_setup,
          memberRel,
          memberAgeGroup,
        ),
      },
    }));
    setShowFamilyForm(true);
    setMemberName('');
    setMemberConditions(['none']);
    setMemberCommute('none');
    setMemberOpenTransit(false);
  };

  const handleUpdateMemberCommute = (
    memberId: string,
    commuteMode: MemberCommuteType,
  ): void => {
    setDraft((prev) => ({
      ...prev,
      members: prev.members.map((m) =>
        m.id === memberId ? { ...m, commute_mode: commuteMode } : m,
      ),
    }));
  };

  const handleToggleMemberTransit = (memberId: string): void => {
    setDraft((prev) => ({
      ...prev,
      members: prev.members.map((m) =>
        m.id === memberId
          ? { ...m, open_to_public_transit: !m.open_to_public_transit }
          : m,
      ),
    }));
  };

  const handleAddMemberRoutine = (memberId: string): void => {
    const trimmed = routineName.trim();
    if (trimmed === '') {
      return;
    }
    const newRoutine: MemberRoutine = {
      id: `mr-${Date.now()}`,
      name: trimmed.slice(0, 60),
      day_type: routineDayType,
      preferred_time: routineTime,
      duration_min: 45,
      intensity: routineIntensity,
      outdoor: routineOutdoor,
    };
    setDraft((prev) => ({
      ...prev,
      members: prev.members.map((m) => {
        if (m.id !== memberId) {
          return m;
        }
        const existing = m.routines ?? [];
        if (existing.length >= 6) {
          return m;
        }
        return { ...m, routines: [...existing, newRoutine] };
      }),
    }));
    setRoutineName('');
    setRoutineMemberId(null);
  };

  const handleRemoveMemberRoutine = (
    memberId: string,
    routineId: string,
  ): void => {
    setDraft((prev) => ({
      ...prev,
      members: prev.members.map((m) =>
        m.id === memberId
          ? {
              ...m,
              routines: (m.routines ?? []).filter((r) => r.id !== routineId),
            }
          : m,
      ),
    }));
  };

  const handleRemoveMember = (id: string): void => {
    setDraft((prev) => ({
      ...prev,
      members: prev.members.filter((m) => m.id !== id),
    }));
  };

  const toggleIndoorDevice = (device: IndoorDeviceType): void => {
    setDraft((prev) => {
      const exists = prev.home_gear.indoor_devices.includes(device);
      return {
        ...prev,
        home_gear: {
          ...prev.home_gear,
          indoor_devices: exists
            ? prev.home_gear.indoor_devices.filter((d) => d !== device)
            : [...prev.home_gear.indoor_devices, device],
        },
      };
    });
  };

  const togglePersonalGear = (gear: PersonalGearType): void => {
    setDraft((prev) => {
      const exists = prev.home_gear.personal_gear.includes(gear);
      return {
        ...prev,
        home_gear: {
          ...prev.home_gear,
          personal_gear: exists
            ? prev.home_gear.personal_gear.filter((g) => g !== gear)
            : [...prev.home_gear.personal_gear, gear],
        },
      };
    });
  };

  const toggleHeatingCooking = (item: HeatingCookingType): void => {
    setDraft((prev) => {
      const exists = prev.home_gear.heating_cooking.includes(item);
      return {
        ...prev,
        home_gear: {
          ...prev.home_gear,
          heating_cooking: exists
            ? prev.home_gear.heating_cooking.filter((h) => h !== item)
            : [...prev.home_gear.heating_cooking, item],
        },
      };
    });
  };

  const togglePet = (pet: PetType): void => {
    setDraft((prev) => {
      const current = prev.lifestyle.pets ?? [];
      const exists = current.includes(pet);
      return {
        ...prev,
        lifestyle: {
          ...prev.lifestyle,
          pets: exists ? current.filter((p) => p !== pet) : [...current, pet],
        },
      };
    });
  };

  const handleAddCustomGear = (): void => {
    const trimmed = customGearInput.trim();
    if (
      trimmed === '' ||
      draft.home_gear.custom_items.includes(trimmed) ||
      draft.home_gear.custom_items.length >= 10
    ) {
      return;
    }
    setDraft((prev) => ({
      ...prev,
      home_gear: {
        ...prev.home_gear,
        custom_items: [...prev.home_gear.custom_items, trimmed.slice(0, 60)],
      },
    }));
    setCustomGearInput('');
  };

  const handleRemoveCustomGear = (item: string): void => {
    setDraft((prev) => ({
      ...prev,
      home_gear: {
        ...prev.home_gear,
        custom_items: prev.home_gear.custom_items.filter((i) => i !== item),
      },
    }));
  };

  const handleAddActivity = (): void => {
    const trimmed = actName.trim();
    if (trimmed === '' || draft.lifestyle.activities.length >= 8) {
      return;
    }
    const nextAct: LifestyleActivity = {
      id: `act-${Date.now()}`,
      name: trimmed.slice(0, 60),
      preferred_time: actTime,
      duration_min: actDuration,
      intensity: actIntensity,
      outdoor: actOutdoor,
    };
    setDraft((prev) => ({
      ...prev,
      lifestyle: {
        ...prev.lifestyle,
        activities: [...prev.lifestyle.activities, nextAct],
      },
    }));
    setActName('');
  };

  const handleRemoveActivity = (id: string): void => {
    setDraft((prev) => ({
      ...prev,
      lifestyle: {
        ...prev.lifestyle,
        activities: prev.lifestyle.activities.filter((a) => a.id !== id),
      },
    }));
  };

  const handleSave = async (): Promise<void> => {
    setIsSaving(true);
    setSaveNotice('');
    setErrorMessage('');
    try {
      const headers = await getAuthHeaders();
      const updatedAccount = await saveAccountSetup(headers, {
        ...draft,
        language: profile.language,
        saved_places: savedPlaces,
      });
      onSavedSetup(updatedAccount);
      setSaveNotice('Setup saved and routine refreshed.');
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not save your setup.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const viewTitle = isSoloMode ? 'My Setup' : 'Household';
  const peopleTabLabel = isSoloMode ? 'About Me' : 'People & Living';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            {isSoloMode ? (
              <SlidersHorizontal
                aria-hidden="true"
                className="h-4 w-4 text-teal-300"
              />
            ) : (
              <Users aria-hidden="true" className="h-4 w-4 text-teal-300" />
            )}
            <h2 className="text-xl font-bold tracking-tight text-white">
              {viewTitle}
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            {isSoloMode
              ? 'Your personal gear, daily schedule, and 7-day exposure check-ins'
              : 'Tailor alerts and routines for everyone in your home'}
          </p>
        </div>
      </div>

      <section className="surface-card overflow-hidden rounded-3xl border border-white/[0.08] bg-slate-900/70 backdrop-blur-xl">
        <div
          role="tablist"
          aria-label="Setup sections"
          className="flex overflow-x-auto border-b border-white/[0.08] bg-slate-950/50 px-4 sm:px-6"
        >
          {(
            [
              ['people', peopleTabLabel],
              ['gear', 'Home & Gear'],
              ['lifestyle', 'Lifestyle & Activities'],
              ['checkin', '7-Day Check-In'],
            ] as const
          ).map(([tabKey, tabLabel]) => (
            <button
              key={tabKey}
              type="button"
              role="tab"
              aria-selected={activeTab === tabKey}
              onClick={() => setActiveTab(tabKey)}
              className={`min-h-[44px] shrink-0 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition sm:px-4 ${
                activeTab === tabKey
                  ? 'border-teal-400 text-teal-300'
                  : 'border-transparent text-slate-400 hover:text-white'
              }`}
            >
              {tabLabel}
            </button>
          ))}
        </div>

        <div className="p-5 sm:p-6">
          {activeTab === 'people' && (
            <div className="space-y-5">
              {isSoloMode && !showFamilyForm && (
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-slate-950/55 p-4">
                  <div>
                    <p className="text-sm font-semibold text-white">
                      Tailored for an individual
                    </p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Guidance focuses on your personal schedule and protection. Add
                      family members anytime to unlock household alerts.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowFamilyForm(true)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-teal-400/40 bg-teal-400/15 px-3.5 py-2 text-xs font-semibold text-teal-200 transition hover:bg-teal-400/25"
                  >
                    <UserPlus aria-hidden="true" className="h-3.5 w-3.5" />
                    <span>Add family member</span>
                  </button>
                </div>
              )}

              <div>
                <label
                  htmlFor="setup-living"
                  className="block text-xs font-medium text-slate-300"
                >
                  Living setup
                </label>
                <select
                  id="setup-living"
                  value={draft.lifestyle.living_setup}
                  onChange={(e) => {
                    const nextVal = e.target.value as LivingSetupType;
                    setDraft((prev) => ({
                      ...prev,
                      lifestyle: {
                        ...prev.lifestyle,
                        living_setup: nextVal,
                      },
                    }));
                    if (nextVal !== 'alone') {
                      setShowFamilyForm(true);
                    }
                  }}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
                >
                  <option value="alone">Living alone</option>
                  <option value="family">Family / partner</option>
                  <option value="with_kids">With kids</option>
                  <option value="with_elderly">With parents / seniors</option>
                  <option value="kids_and_parents">
                    Kids &amp; parents (Joint family)
                  </option>
                  <option value="roommates">Roommates / PG / Hostel</option>
                </select>
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-300">
                  Pets at home (optional)
                </span>
                <div
                  role="group"
                  aria-label="Pets at home"
                  className="mt-2 flex flex-wrap gap-2"
                >
                  {PET_OPTIONS.map((pet) => {
                    const active = (draft.lifestyle.pets ?? []).includes(
                      pet.value,
                    );
                    return (
                      <button
                        key={pet.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => togglePet(pet.value)}
                        className={`min-h-[36px] rounded-full border px-3 py-1 text-xs font-medium transition ${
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

              {draft.members.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Household members ({draft.members.length}/12)
                  </h3>
                  <div className="space-y-3">
                    {draft.members.map((member) => {
                      const routines = member.routines ?? [];
                      const isAddingRoutine = routineMemberId === member.id;
                      return (
                        <div
                          key={member.id}
                          className="space-y-3 rounded-2xl border border-white/10 bg-slate-950/60 p-4"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p className="text-sm font-semibold text-white">
                                {member.name}{' '}
                                <span className="text-xs font-normal text-slate-400">
                                  ({member.relationship} · {member.age_group})
                                </span>
                              </p>
                              <p className="text-xs text-teal-300">
                                {member.conditions.join(', ')}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemoveMember(member.id)}
                              className="min-h-[36px] rounded-lg border border-rose-500/30 px-2.5 py-1 text-xs text-rose-300 hover:bg-rose-500/20"
                            >
                              Remove
                            </button>
                          </div>

                          <div className="grid grid-cols-1 gap-2.5 border-t border-white/[0.08] pt-3 sm:grid-cols-2">
                            <div>
                              <label
                                htmlFor={`commute-${member.id}`}
                                className="block text-[11px] font-medium text-slate-400"
                              >
                                Commute mode
                              </label>
                              <select
                                id={`commute-${member.id}`}
                                value={member.commute_mode ?? 'none'}
                                onChange={(e) =>
                                  handleUpdateMemberCommute(
                                    member.id,
                                    e.target.value as MemberCommuteType,
                                  )
                                }
                                className="mt-1 min-h-[38px] w-full rounded-lg border border-white/15 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                              >
                                <option value="none">None / minimal</option>
                                <option value="two_wheeler">Two-wheeler</option>
                                <option value="auto_rickshaw">
                                  Auto-rickshaw / Open-air cab
                                </option>
                                <option value="car_ac">Car (AC)</option>
                                <option value="public_transit">
                                  Public transit
                                </option>
                                <option value="school_bus">School bus</option>
                                <option value="walk_cycle">Walk / cycle</option>
                              </select>
                            </div>

                            <label className="flex min-h-[38px] cursor-pointer items-center gap-2 self-end rounded-lg border border-white/10 bg-slate-900/60 px-3 py-1.5 text-xs text-slate-200">
                              <input
                                type="checkbox"
                                checked={Boolean(member.open_to_public_transit)}
                                onChange={() =>
                                  handleToggleMemberTransit(member.id)
                                }
                                className="h-4 w-4 rounded border-white/20 bg-slate-950 text-teal-400"
                              />
                              <span>Open to public transit tips</span>
                            </label>
                          </div>

                          {routines.length > 0 && (
                            <div className="space-y-1.5">
                              <p className="text-[11px] font-medium text-slate-400">
                                Member routines ({routines.length}/6)
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                {routines.map((rt) => (
                                  <span
                                    key={rt.id}
                                    className="inline-flex items-center gap-2 rounded-full border border-teal-400/25 bg-teal-500/10 px-3 py-1 text-xs text-teal-100"
                                  >
                                    <span className="font-semibold">
                                      {rt.name}
                                    </span>
                                    <span className="text-slate-300">
                                      {rt.day_type} ·{' '}
                                      {format12HourTime(rt.preferred_time)}
                                    </span>
                                    <button
                                      type="button"
                                      aria-label={`Remove routine ${rt.name}`}
                                      onClick={() =>
                                        handleRemoveMemberRoutine(
                                          member.id,
                                          rt.id,
                                        )
                                      }
                                      className="text-slate-300 hover:text-rose-300"
                                    >
                                      ×
                                    </button>
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}

                          {isAddingRoutine ? (
                            <div className="space-y-2.5 rounded-xl border border-white/10 bg-slate-900/70 p-3">
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <div>
                                  <label
                                    htmlFor={`routine-name-${member.id}`}
                                    className="block text-[11px] font-medium text-slate-300"
                                  >
                                    Routine name
                                  </label>
                                  <input
                                    id={`routine-name-${member.id}`}
                                    type="text"
                                    value={routineName}
                                    onChange={(e) =>
                                      setRoutineName(e.target.value)
                                    }
                                    placeholder="e.g. After-school play"
                                    className="mt-1 min-h-[38px] w-full rounded-lg border border-white/15 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                                  />
                                </div>
                                <div>
                                  <label
                                    htmlFor={`routine-day-${member.id}`}
                                    className="block text-[11px] font-medium text-slate-300"
                                  >
                                    Schedule
                                  </label>
                                  <select
                                    id={`routine-day-${member.id}`}
                                    value={routineDayType}
                                    onChange={(e) =>
                                      setRoutineDayType(
                                        e.target.value as RoutineDayType,
                                      )
                                    }
                                    className="mt-1 min-h-[38px] w-full rounded-lg border border-white/15 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                                  >
                                    <option value="weekday">Weekday</option>
                                    <option value="weekend">Weekend</option>
                                    <option value="daily">Daily</option>
                                  </select>
                                </div>
                                <div>
                                  <label
                                    htmlFor={`routine-time-${member.id}`}
                                    className="block text-[11px] font-medium text-slate-300"
                                  >
                                    Preferred time
                                  </label>
                                  <input
                                    id={`routine-time-${member.id}`}
                                    type="time"
                                    value={routineTime}
                                    onChange={(e) =>
                                      setRoutineTime(e.target.value)
                                    }
                                    className="mt-1 min-h-[38px] w-full rounded-lg border border-white/15 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                                  />
                                </div>
                                <div>
                                  <label
                                    htmlFor={`routine-intensity-${member.id}`}
                                    className="block text-[11px] font-medium text-slate-300"
                                  >
                                    Intensity
                                  </label>
                                  <select
                                    id={`routine-intensity-${member.id}`}
                                    value={routineIntensity}
                                    onChange={(e) =>
                                      setRoutineIntensity(
                                        e.target.value as
                                          | 'low'
                                          | 'moderate'
                                          | 'high',
                                      )
                                    }
                                    className="mt-1 min-h-[38px] w-full rounded-lg border border-white/15 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                                  >
                                    <option value="low">Low</option>
                                    <option value="moderate">Moderate</option>
                                    <option value="high">High</option>
                                  </select>
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <label className="flex items-center gap-2 text-xs text-slate-200">
                                  <input
                                    type="checkbox"
                                    checked={routineOutdoor}
                                    onChange={(e) =>
                                      setRoutineOutdoor(e.target.checked)
                                    }
                                    className="h-4 w-4 rounded border-white/20 bg-slate-950 text-teal-400"
                                  />
                                  Outdoor activity
                                </label>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setRoutineMemberId(null)}
                                    className="min-h-[34px] rounded-lg border border-white/15 px-3 py-1 text-xs text-slate-300 hover:bg-white/10"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    disabled={routineName.trim() === ''}
                                    onClick={() =>
                                      handleAddMemberRoutine(member.id)
                                    }
                                    className="min-h-[34px] rounded-lg bg-teal-400 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-teal-300 disabled:opacity-40"
                                  >
                                    Save routine
                                  </button>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setRoutineMemberId(member.id)}
                              className="min-h-[36px] rounded-lg border border-white/15 bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-teal-200 hover:border-teal-400/40 hover:bg-teal-400/10"
                            >
                              + Add routine for {member.name}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {showFamilyForm && (
                <div className="space-y-3 rounded-2xl border border-white/10 bg-slate-950/50 p-4">
                  <h3 className="text-sm font-semibold text-white">
                    Add household member
                  </h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="member-name"
                        className="block text-xs font-medium text-slate-300"
                      >
                        Name
                      </label>
                      <input
                        id="member-name"
                        type="text"
                        value={memberName}
                        onChange={(e) => setMemberName(e.target.value)}
                        placeholder="e.g. Kabir"
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="member-rel"
                        className="block text-xs font-medium text-slate-300"
                      >
                        Relationship
                      </label>
                      <select
                        id="member-rel"
                        value={memberRel}
                        onChange={(e) =>
                          setMemberRel(e.target.value as RelationshipType)
                        }
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white"
                      >
                        <option value="self">Self</option>
                        <option value="partner">Partner</option>
                        <option value="child">Child</option>
                        <option value="parent">Parent</option>
                        <option value="elderly">Senior</option>
                        <option value="roommate">Roommate</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="member-age-group"
                        className="block text-xs font-medium text-slate-300"
                      >
                        Age group
                      </label>
                      <select
                        id="member-age-group"
                        value={memberAgeGroup}
                        onChange={(e) =>
                          setMemberAgeGroup(e.target.value as AgeGroupType)
                        }
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white"
                      >
                        <option value="infant">Infant (0–2)</option>
                        <option value="child">Child (3–12)</option>
                        <option value="teen">Teen (13–17)</option>
                        <option value="adult">Adult (18–59)</option>
                        <option value="senior">Senior (60+)</option>
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="member-role"
                        className="block text-xs font-medium text-slate-300"
                      >
                        Daily role
                      </label>
                      <select
                        id="member-role"
                        value={memberRole}
                        onChange={(e) =>
                          setMemberRole(e.target.value as DailyRoleType)
                        }
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white"
                      >
                        <option value="office_commuter">Office commuter</option>
                        <option value="school_student">School student</option>
                        <option value="infant_toddler">
                          Infant / Toddler (Home or Daycare)
                        </option>
                        <option value="wfh">Work from home</option>
                        <option value="outdoor_worker">Outdoor worker</option>
                        <option value="runner_athlete">Runner / athlete</option>
                        <option value="homemaker">Homemaker</option>
                        <option value="retired">Retired</option>
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="member-commute"
                        className="block text-xs font-medium text-slate-300"
                      >
                        Commute mode
                      </label>
                      <select
                        id="member-commute"
                        value={memberCommute}
                        onChange={(e) =>
                          setMemberCommute(e.target.value as MemberCommuteType)
                        }
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white"
                      >
                        <option value="none">None / minimal</option>
                        <option value="two_wheeler">Two-wheeler</option>
                        <option value="auto_rickshaw">
                          Auto-rickshaw / Open-air cab
                        </option>
                        <option value="car_ac">Car (AC)</option>
                        <option value="public_transit">Public transit</option>
                        <option value="school_bus">School bus</option>
                        <option value="walk_cycle">Walk / cycle</option>
                      </select>
                    </div>
                    <label className="flex min-h-[44px] cursor-pointer items-center gap-2 self-end rounded-xl border border-white/10 bg-slate-900/60 px-3 py-2 text-xs text-slate-200">
                      <input
                        id="member-open-transit"
                        type="checkbox"
                        checked={memberOpenTransit}
                        onChange={(e) => setMemberOpenTransit(e.target.checked)}
                        className="h-4 w-4 rounded border-white/20 bg-slate-950 text-teal-400"
                      />
                      <span>Open to public transit suggestions</span>
                    </label>
                  </div>

                  <div>
                    <span className="block text-xs font-medium text-slate-300">
                      Health sensitivities
                    </span>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {CONDITION_OPTIONS.map((opt) => {
                        const active = memberConditions.includes(opt.value);
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => toggleMemberCondition(opt.value)}
                            className={`min-h-[36px] rounded-full border px-3 py-1 text-xs font-medium ${
                              active
                                ? 'border-teal-400 bg-teal-400/20 text-teal-200'
                                : 'border-white/10 text-slate-300'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleAddMember}
                    disabled={memberName.trim() === ''}
                    className="min-h-[40px] rounded-xl border border-teal-400/40 bg-teal-400/15 px-3.5 py-2 text-xs font-semibold text-teal-200 hover:bg-teal-400/25 disabled:opacity-40"
                  >
                    + Add member
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === 'gear' && (
            <div className="space-y-5">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Indoor air &amp; climate
                </h3>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {INDOOR_DEVICE_OPTIONS.map((item) => {
                    const active = draft.home_gear.indoor_devices.includes(
                      item.value,
                    );
                    return (
                      <button
                        key={item.value}
                        type="button"
                        onClick={() => toggleIndoorDevice(item.value)}
                        aria-pressed={active}
                        className={`min-h-[42px] rounded-xl border px-3 py-2 text-left text-xs font-medium transition ${
                          active
                            ? 'border-teal-400 bg-teal-400/15 text-teal-200'
                            : 'border-white/10 bg-slate-950/50 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        {active ? 'Using ' : '+ '}
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Personal protection
                </h3>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {PERSONAL_GEAR_OPTIONS.map((item) => {
                    const active = draft.home_gear.personal_gear.includes(
                      item.value,
                    );
                    return (
                      <button
                        key={item.value}
                        type="button"
                        onClick={() => togglePersonalGear(item.value)}
                        aria-pressed={active}
                        className={`min-h-[42px] rounded-xl border px-3 py-2 text-left text-xs font-medium transition ${
                          active
                            ? 'border-teal-400 bg-teal-400/15 text-teal-200'
                            : 'border-white/10 bg-slate-950/50 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        {active ? 'Using ' : '+ '}
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Indoor Sources, Cooking &amp; Heating
                </h3>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {HEATING_COOKING_OPTIONS.map((item) => {
                    const active = draft.home_gear.heating_cooking.includes(
                      item.value,
                    );
                    return (
                      <button
                        key={item.value}
                        type="button"
                        onClick={() => toggleHeatingCooking(item.value)}
                        aria-pressed={active}
                        className={`min-h-[42px] rounded-xl border px-3 py-2 text-left text-xs font-medium transition ${
                          active
                            ? 'border-teal-400 bg-teal-400/15 text-teal-200'
                            : 'border-white/10 bg-slate-950/50 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        {active ? 'Using ' : '+ '}
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label
                  htmlFor="custom-gear-input"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-400"
                >
                  Custom equipment
                </label>
                <div className="mt-2 flex gap-2">
                  <input
                    id="custom-gear-input"
                    type="text"
                    value={customGearInput}
                    onChange={(e) => setCustomGearInput(e.target.value)}
                    placeholder="e.g. Bedroom Dyson"
                    className="min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-1.5 text-sm text-white"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomGear}
                    className="min-h-[44px] shrink-0 rounded-xl border border-white/15 px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
                  >
                    Add gear
                  </button>
                </div>
                {draft.home_gear.custom_items.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {draft.home_gear.custom_items.map((item) => (
                      <span
                        key={item}
                        className="inline-flex items-center gap-1.5 rounded-full border border-teal-400/30 bg-teal-400/10 px-3 py-1 text-xs text-teal-200"
                      >
                        {item}
                        <button
                          type="button"
                          onClick={() => handleRemoveCustomGear(item)}
                          aria-label={`Remove ${item}`}
                          className="text-slate-300 hover:text-rose-400"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'lifestyle' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="setup-work-mode"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Work mode
                  </label>
                  <select
                    id="setup-work-mode"
                    value={draft.lifestyle.work_mode}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        lifestyle: {
                          ...prev.lifestyle,
                          work_mode: e.target.value as WorkModeType,
                        },
                      }))
                    }
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
                  >
                    <option value="office">Office</option>
                    <option value="hybrid">Hybrid</option>
                    <option value="wfh">Work from home</option>
                    <option value="field_outdoor">Field / outdoor</option>
                    <option value="student">Student</option>
                    <option value="homemaker">Homemaker</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="setup-commute-mode"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Commute mode
                  </label>
                  <select
                    id="setup-commute-mode"
                    value={draft.lifestyle.commute_mode}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        lifestyle: {
                          ...prev.lifestyle,
                          commute_mode: e.target.value as CommuteModeType,
                        },
                      }))
                    }
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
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
                <div>
                  <label
                    htmlFor="setup-wake-time"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Wake time
                  </label>
                  <input
                    id="setup-wake-time"
                    type="time"
                    value={draft.lifestyle.wake_time}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        lifestyle: {
                          ...prev.lifestyle,
                          wake_time: e.target.value,
                        },
                      }))
                    }
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label
                    htmlFor="setup-sleep-time"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Sleep time
                  </label>
                  <input
                    id="setup-sleep-time"
                    type="time"
                    value={draft.lifestyle.sleep_time}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        lifestyle: {
                          ...prev.lifestyle,
                          sleep_time: e.target.value,
                        },
                      }))
                    }
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
              </div>

              {draft.lifestyle.activities.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Daily activities ({draft.lifestyle.activities.length}/8)
                  </h3>
                  <div className="space-y-2">
                    {draft.lifestyle.activities.map((act) => (
                      <div
                        key={act.id}
                        className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-slate-950/60 p-3"
                      >
                        <div>
                          <p className="text-sm font-semibold text-white">
                            {act.name}
                          </p>
                          <p className="text-xs text-slate-400">
                            {act.preferred_time} · {act.duration_min} min ·{' '}
                            {act.intensity} ·{' '}
                            {act.outdoor ? 'Outdoor' : 'Indoor'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveActivity(act.id)}
                          className="min-h-[36px] rounded-lg border border-rose-500/30 px-2.5 py-1 text-xs text-rose-300 hover:bg-rose-500/20"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-3 rounded-2xl border border-white/10 bg-slate-950/50 p-4">
                <h3 className="text-sm font-semibold text-white">
                  Add regular activity
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="act-name"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Activity name
                    </label>
                    <input
                      id="act-name"
                      type="text"
                      value={actName}
                      onChange={(e) => setActName(e.target.value)}
                      placeholder="e.g. Morning Run"
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="act-time"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Preferred time
                    </label>
                    <input
                      id="act-time"
                      type="time"
                      value={actTime}
                      onChange={(e) => setActTime(e.target.value)}
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="act-duration"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Duration (minutes)
                    </label>
                    <input
                      id="act-duration"
                      type="number"
                      min={5}
                      max={480}
                      value={actDuration}
                      onChange={(e) => setActDuration(Number(e.target.value))}
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="act-intensity"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Intensity
                    </label>
                    <select
                      id="act-intensity"
                      value={actIntensity}
                      onChange={(e) =>
                        setActIntensity(
                          e.target.value as 'low' | 'moderate' | 'high',
                        )
                      }
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white"
                    >
                      <option value="low">Low</option>
                      <option value="moderate">Moderate</option>
                      <option value="high">High</option>
                    </select>
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-200">
                  <input
                    type="checkbox"
                    checked={actOutdoor}
                    onChange={(e) => setActOutdoor(e.target.checked)}
                    className="h-4 w-4 rounded border-white/20 bg-slate-900 text-teal-400"
                  />
                  Performed outdoors
                </label>
                <button
                  type="button"
                  onClick={handleAddActivity}
                  disabled={actName.trim() === ''}
                  className="min-h-[40px] rounded-xl border border-teal-400/40 bg-teal-400/15 px-3.5 py-2 text-xs font-semibold text-teal-200 hover:bg-teal-400/25 disabled:opacity-40"
                >
                  + Add activity
                </button>
              </div>
            </div>
          )}

          {activeTab === 'checkin' && (
            <ExposureMemoryCard
              userId={userId}
              isAuthenticated={isAuthenticated}
              conditions={conditions}
              memory={memory}
              onCheckInSuccess={onCheckInSuccess}
            />
          )}

          {activeTab !== 'checkin' && (
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
              <div className="text-xs">
                {saveNotice !== '' && (
                  <span className="text-emerald-300">{saveNotice}</span>
                )}
                {errorMessage !== '' && (
                  <span className="text-rose-400">{errorMessage}</span>
                )}
              </div>
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={isSaving}
                className="min-h-[44px] rounded-xl bg-teal-400 px-5 py-2.5 text-xs font-semibold text-slate-950 transition hover:bg-teal-300 disabled:opacity-50"
              >
                {isSaving ? 'Saving...' : 'Save setup & refresh plan'}
              </button>
            </div>
          )}
        </div>
      </section>

      <section
        aria-labelledby="account-prefs-heading"
        className="surface-card rounded-3xl border border-white/[0.08] bg-slate-900/70 p-5 backdrop-blur-xl sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3
              id="account-prefs-heading"
              className="text-base font-semibold text-white"
            >
              Account &amp; preferences
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              {isAuthenticated
                ? `Signed in as ${userDisplayName ?? 'Google user'} · Synced across devices`
                : 'Using guest mode · Data is stored on this device'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Language preference"
              className="inline-flex rounded-xl border border-white/[0.08] bg-white/[0.04] p-0.5"
            >
              {LANGUAGES.map((lang) => {
                const active = profile.language === lang;
                return (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => onChangeLanguage(lang)}
                    className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-medium transition ${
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
              onClick={onOpenProfileDrawer}
              className="min-h-[40px] rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/10"
            >
              Profile &amp; preferences
            </button>

            {isAuthEnabled && !isAuthenticated && (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-slate-200"
              >
                <LogIn aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Sign in with Google</span>
              </button>
            )}

            {isAuthEnabled && isAuthenticated && (
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-500/30 px-3.5 py-2 text-xs font-medium text-rose-300 transition hover:bg-rose-500/15"
              >
                <LogOut aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Sign out</span>
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
