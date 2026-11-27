import { useEffect, useState } from 'react';
import { fetchAccountMe, saveAccountSetup } from '../lib/api';
import { useAuth } from '../lib/auth';
import type {
  AccountResponse,
  AgeGroupType,
  CommuteModeType,
  DailyRoleType,
  HealthConditionType,
  HeatingCookingType,
  HouseholdMember,
  IndoorDeviceType,
  LanguageType,
  LifestyleActivity,
  LivingSetupType,
  PersonalGearType,
  PetType,
  RelationshipType,
  SavedPlace,
  UserSetup,
  WorkModeType,
} from '../types/conditions';

interface SetupModalProps {
  isOpen: boolean;
  initialSetup: UserSetup | null;
  savedPlaces: SavedPlace[];
  language: LanguageType;
  displayName: string;
  onClose: () => void;
  onSaved: (account: AccountResponse) => void;
}

type SetupTab = 'household' | 'gear' | 'lifestyle';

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

/**
 * Tabbed My Setup modal for configuring Household Members, Home & Gear
 * (including custom equipment), and Lifestyle & Daily Activities.
 */
export function SetupModal({
  isOpen,
  initialSetup,
  savedPlaces,
  language,
  displayName,
  onClose,
  onSaved,
}: SetupModalProps): JSX.Element | null {
  const { getAuthHeaders } = useAuth();
  const [activeTab, setActiveTab] = useState<SetupTab>('household');
  const [draft, setDraft] = useState<UserSetup>(() =>
    initialSetup ?? createEmptySetup(displayName, language, savedPlaces),
  );
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');

  // Member add form state
  const [memberName, setMemberName] = useState<string>('');
  const [memberRel, setMemberRel] = useState<RelationshipType>('child');
  const [memberAgeGroup, setMemberAgeGroup] = useState<AgeGroupType>('child');
  const [memberConditions, setMemberConditions] = useState<
    HealthConditionType[]
  >(['none']);
  const [memberRole, setMemberRole] = useState<DailyRoleType>('school_student');

  // Custom gear input state
  const [customGearInput, setCustomGearInput] = useState<string>('');

  // Activity add form state
  const [actName, setActName] = useState<string>('');
  const [actTime, setActTime] = useState<string>('07:00');
  const [actDuration, setActDuration] = useState<number>(30);
  const [actIntensity, setActIntensity] = useState<'low' | 'moderate' | 'high'>(
    'moderate',
  );
  const [actOutdoor, setActOutdoor] = useState<boolean>(true);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const controller = new AbortController();
    void getAuthHeaders()
      .then((headers) => fetchAccountMe(headers, controller.signal))
      .then((account) => {
        if (!controller.signal.aborted) {
          setDraft(
            account.setup ??
              createEmptySetup(displayName, language, savedPlaces),
          );
        }
      })
      .catch(() => {
        // Keep initialSetup if fetch fails.
      });
    return () => {
      controller.abort();
    };
  }, [isOpen, getAuthHeaders, displayName, language, savedPlaces]);

  if (!isOpen) {
    return null;
  }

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
    };
    setDraft((prev) => ({
      ...prev,
      members: [...prev.members, nextMember],
    }));
    setMemberName('');
    setMemberConditions(['none']);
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
    setErrorMessage('');
    try {
      const headers = await getAuthHeaders();
      const updatedAccount = await saveAccountSetup(headers, {
        ...draft,
        saved_places: savedPlaces,
      });
      onSaved(updatedAccount);
      onClose();
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not save your setup.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="setup-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/80 p-0 backdrop-blur-md sm:items-center sm:p-4"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-white/[0.08] bg-slate-900 text-slate-100 shadow-2xl sm:rounded-2xl">
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-white/20 sm:hidden" />
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div>
            <h2
              id="setup-modal-title"
              className="text-base font-bold text-white"
            >
              My Setup
            </h2>
            <p className="text-xs text-slate-400">
              Tailor safety alerts and daily routines to your household and gear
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

        <div
          role="tablist"
          aria-label="Setup sections"
          className="flex border-b border-white/10 bg-slate-950/50 px-5"
        >
          {(
            [
              ['household', 'Household'],
              ['gear', 'Home & Gear'],
              ['lifestyle', 'Lifestyle'],
            ] as const
          ).map(([tabKey, tabLabel]) => (
            <button
              key={tabKey}
              type="button"
              role="tab"
              aria-selected={activeTab === tabKey}
              onClick={() => setActiveTab(tabKey)}
              className={`border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
                activeTab === tabKey
                  ? 'border-teal-400 text-teal-300'
                  : 'border-transparent text-slate-400 hover:text-white'
              }`}
            >
              {tabLabel}
            </button>
          ))}
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {activeTab === 'household' && (
            <div className="space-y-4">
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
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      lifestyle: {
                        ...prev.lifestyle,
                        living_setup: e.target.value as LivingSetupType,
                      },
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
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
                        className={`min-h-[34px] rounded-full border px-3 py-1 text-xs font-medium transition ${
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
                  <div className="space-y-2">
                    {draft.members.map((member) => (
                      <div
                        key={member.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/60 p-3"
                      >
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
                          className="rounded-md border border-rose-500/30 px-2.5 py-1 text-xs text-rose-300 hover:bg-rose-500/20"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-3 rounded-xl border border-white/10 bg-slate-950/50 p-4">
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
                      className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white"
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
                      className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white"
                    >
                      <option value="self">Self</option>
                      <option value="partner">Partner</option>
                      <option value="child">Child</option>
                      <option value="parent">Parent</option>
                      <option value="elderly">Elderly</option>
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
                      className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white"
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
                      className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white"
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
                          className={`rounded-full border px-3 py-1 text-xs font-medium ${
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
                  className="rounded-lg border border-teal-400/40 bg-teal-400/15 px-3 py-1.5 text-xs font-semibold text-teal-200 hover:bg-teal-400/25 disabled:opacity-40"
                >
                  + Add member
                </button>
              </div>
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
                        className={`rounded-xl border px-3 py-2 text-left text-xs font-medium transition ${
                          active
                            ? 'border-teal-400 bg-teal-400/15 text-teal-200'
                            : 'border-white/10 bg-slate-950/50 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        {active ? '✓ ' : '+ '}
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
                        className={`rounded-xl border px-3 py-2 text-left text-xs font-medium transition ${
                          active
                            ? 'border-teal-400 bg-teal-400/15 text-teal-200'
                            : 'border-white/10 bg-slate-950/50 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        {active ? '✓ ' : '+ '}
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
                        className={`rounded-xl border px-3 py-2 text-left text-xs font-medium transition ${
                          active
                            ? 'border-teal-400 bg-teal-400/15 text-teal-200'
                            : 'border-white/10 bg-slate-950/50 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        {active ? '✓ ' : '+ '}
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
                    className="w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-1.5 text-sm text-white"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomGear}
                    className="shrink-0 rounded-lg border border-white/15 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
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
                    className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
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
                    className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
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
                    className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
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
                    className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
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
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/60 p-3"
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
                          className="rounded-md border border-rose-500/30 px-2.5 py-1 text-xs text-rose-300 hover:bg-rose-500/20"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-3 rounded-xl border border-white/10 bg-slate-950/50 p-4">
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
                      className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white"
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
                      className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white"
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
                      className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white"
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
                      className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white"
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
                  className="rounded-lg border border-teal-400/40 bg-teal-400/15 px-3 py-1.5 text-xs font-semibold text-teal-200 hover:bg-teal-400/25 disabled:opacity-40"
                >
                  + Add activity
                </button>
              </div>
            </div>
          )}
        </div>

        {errorMessage !== '' && (
          <p className="px-5 pb-2 text-xs text-rose-400">{errorMessage}</p>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-white/10 px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/15 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={isSaving}
            className="rounded-lg bg-teal-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-teal-300 disabled:opacity-50"
          >
            {isSaving ? 'Saving...' : 'Save setup & refresh plan'}
          </button>
        </div>
      </div>
    </div>
  );
}
