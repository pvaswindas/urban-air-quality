import { useEffect, useMemo, useState } from 'react';
import {
  Car,
  Check,
  ChevronDown,
  ChevronUp,
  Dog,
  Fan,
  HeartPulse,
  PawPrint,
  Plus,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  Wind,
  X,
} from 'lucide-react';
import { ExposureMemoryCard } from '../components/ExposureMemoryCard';
import { RelationshipPicker } from '../components/RelationshipPicker';
import { fetchAccountMe, saveAccountSetup } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatRelationshipLabel } from '../lib/profile';
import { format12HourTime } from '../lib/time';
import { getCpcbBandMeta } from '../lib/todayBriefing';
import type {
  AccountResponse,
  AgeGroupType,
  ConditionsResponse,
  HealthConditionType,
  HeatingCookingType,
  HouseholdMember,
  IndoorDeviceType,
  LanguageType,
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
} from '../types/conditions';
import type { UserProfile } from '../types/profile';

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
  onGoToDayPlan: () => void;
}

const AGE_GROUP_OPTIONS: readonly { value: AgeGroupType; label: string }[] = [
  { value: 'infant', label: 'Infant (0–2)' },
  { value: 'child', label: 'Child (3–12)' },
  { value: 'teen', label: 'Teen' },
  { value: 'adult', label: 'Adult' },
  { value: 'senior', label: 'Senior (60+)' },
];

const COMMUTE_OPTIONS: readonly { value: MemberCommuteType; label: string }[] = [
  { value: 'none', label: 'Home / None' },
  { value: 'school_bus', label: 'School Bus' },
  { value: 'car_ac', label: 'Car (AC)' },
  { value: 'public_transit', label: 'Metro / Transit' },
  { value: 'two_wheeler', label: 'Two-Wheeler' },
  { value: 'walk_cycle', label: 'Walk / Cycle' },
];

const CONDITION_OPTIONS: readonly {
  value: HealthConditionType;
  label: string;
}[] = [
  { value: 'none', label: 'None' },
  { value: 'asthma', label: 'Asthma' },
  { value: 'copd', label: 'COPD' },
  { value: 'allergies_sinusitis', label: 'Allergies / Sinusitis' },
  { value: 'sensitive_eyes', label: 'Dry / Sensitive eyes' },
  { value: 'heart_condition', label: 'Heart condition' },
  { value: 'pregnancy', label: 'Pregnancy' },
  { value: 'migraines', label: 'Migraines' },
];

const INDOOR_DEVICE_OPTIONS: readonly {
  value: IndoorDeviceType;
  label: string;
}[] = [
  { value: 'hepa_purifier', label: 'HEPA Air Purifier' },
  { value: 'ac_pm25_filter', label: 'AC with PM2.5 Filter' },
  { value: 'standard_split_ac', label: 'Standard Split AC' },
  { value: 'desert_air_cooler', label: 'Evaporative Air Cooler' },
  { value: 'kitchen_chimney_exhaust', label: 'Kitchen Chimney / Exhaust' },
  { value: 'cross_ventilation', label: 'Cross-Ventilation' },
  { value: 'humidifier', label: 'Heater / Humidifier' },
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
  { value: 'car_hepa_filter', label: 'Car AC Recirculate / HEPA' },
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

const PET_CARDS: readonly { value: PetType; label: string }[] = [
  { value: 'dog', label: 'Dog' },
  { value: 'cat', label: 'Cat' },
  { value: 'bird', label: 'Bird / Small Pet' },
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
  if (
    rel === 'parent' ||
    rel === 'father' ||
    rel === 'mother' ||
    rel === 'grandparent' ||
    rel === 'elderly' ||
    ageGroup === 'senior'
  ) {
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
 * Household setup view with Live Advice Tuning preview rail, People & Sensitivities
 * modal with zero native `<select>` controls, 2x2 Home Gear toggle cards, Pets, and 7-Day Check-In.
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
  onGoToDayPlan,
}: HouseholdViewProps): JSX.Element {
  const { isAuthenticated, getAuthHeaders } = useAuth();

  const [draft, setDraft] = useState<UserSetup>(
    () =>
      initialSetup ??
      createEmptySetup(profile.displayName, profile.language, savedPlaces),
  );
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveNotice, setSaveNotice] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');

  // Add Person modal/sheet state
  const [isAddPersonOpen, setIsAddPersonOpen] = useState<boolean>(false);
  const [memberName, setMemberName] = useState<string>('');
  const [memberRel, setMemberRel] = useState<RelationshipType>('child');
  const [memberAgeGroup, setMemberAgeGroup] = useState<AgeGroupType>('child');
  const [memberConditions, setMemberConditions] = useState<
    HealthConditionType[]
  >(['none']);
  const [memberCommute, setMemberCommute] =
    useState<MemberCommuteType>('none');

  // Per-member inline routine editor state
  const [routineMemberId, setRoutineMemberId] = useState<string | null>(null);
  const [routineName, setRoutineName] = useState<string>('');
  const [routineDayType, setRoutineDayType] =
    useState<RoutineDayType>('weekday');
  const [routineTime, setRoutineTime] = useState<string>('16:00');

  // Advanced gear disclosure
  const [showMoreGear, setShowMoreGear] = useState<boolean>(false);
  const [customGearInput, setCustomGearInput] = useState<string>('');

  useEffect(() => {
    const controller = new AbortController();
    void getAuthHeaders()
      .then((headers) => fetchAccountMe(headers, controller.signal))
      .then((account) => {
        if (!controller.signal.aborted && account.setup !== null) {
          setDraft(account.setup);
        }
      })
      .catch(() => {
        // Keep initialSetup if fetch fails.
      });
    return () => {
      controller.abort();
    };
  }, [getAuthHeaders]);

  useEffect(() => {
    if (!isAddPersonOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setIsAddPersonOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAddPersonOpen]);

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
      daily_role:
        memberAgeGroup === 'child'
          ? 'school_student'
          : memberAgeGroup === 'senior'
            ? 'retired'
            : 'office_commuter',
      commute_mode: memberCommute,
      open_to_public_transit: false,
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
    setMemberName('');
    setMemberConditions(['none']);
    setMemberCommute('none');
    setIsAddPersonOpen(false);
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
      intensity: 'moderate',
      outdoor: true,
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
      setSaveNotice('Setup saved and daily advice refreshed.');
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not save your setup.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  // Live "How Your Advice Is Tuned" calculations
  const activeTuning = useMemo(() => {
    const pills: string[] = [];
    const rules: string[] = [];

    const sensitiveMembers = draft.members.filter(
      (m) =>
        m.age_group === 'child' ||
        m.age_group === 'infant' ||
        m.age_group === 'senior' ||
        m.conditions.some((c) => c !== 'none'),
    );

    if (draft.members.length > 0) {
      pills.push(
        `${draft.members.length} ${draft.members.length === 1 ? 'person' : 'people'}`,
      );
    }
    if (sensitiveMembers.length > 0) {
      pills.push('Sensitive lung / age guard');
      rules.push(
        `Stricter outdoor warnings for ${sensitiveMembers
          .map((m) => m.name)
          .slice(0, 3)
          .join(', ')}`,
      );
    }

    const hasPurifier = draft.home_gear.indoor_devices.includes('hepa_purifier');
    const hasN95 = draft.home_gear.personal_gear.includes('n95_ffp2_mask');
    const hasCarRecirc =
      draft.home_gear.personal_gear.includes('car_hepa_filter');
    const hasHumidifier =
      draft.home_gear.indoor_devices.includes('humidifier') ||
      draft.home_gear.heating_cooking.includes('electric_heater');

    if (hasPurifier) {
      pills.push('HEPA Purifier');
      rules.push('Purifier high-mode & post-ventilation sealing reminders');
    }
    if (hasN95) {
      pills.push('N95 Masks');
      rules.push('Quick-carry checklist prioritizes fitted N95 masks');
    }
    if (hasCarRecirc) {
      pills.push('Car AC Recirculate');
      rules.push('Commute advice reminds to switch cabin air to recirculate');
    }
    if (hasHumidifier) {
      pills.push('Heater / Humidifier');
    }
    if ((draft.lifestyle.pets ?? []).length > 0) {
      pills.push('Pets at home');
      rules.push('Street-level smog alerts active for outdoor pet walks');
    }

    if (rules.length === 0) {
      rules.push('Standard CPCB NAQI adult guidance is currently active');
    }

    const naqi = conditions.naqi.index;
    const band = getCpcbBandMeta(naqi);
    const hasSensitive = sensitiveMembers.length > 0;
    const exampleBriefing =
      naqi > 200
        ? hasSensitive
          ? `Air is ${band.label} (${naqi}). Keep ${sensitiveMembers[0].name} indoors during morning peaks${hasPurifier ? ' with HEPA on high' : ''}; shift outdoor trips to the cleanest afternoon slot.`
          : `Air is ${band.label} (${naqi}). Skip peak-hour walks${hasN95 ? ' or wear your N95 mask' : ''} and vent briefly in mid-afternoon.`
        : naqi > 100
          ? hasSensitive
            ? `Air is ${band.label} (${naqi}). Shorten outdoor time for ${sensitiveMembers[0].name} and pick afternoon windows over morning rush hours.`
            : `Air is ${band.label} (${naqi}). Normal chores are fine; prefer mid-afternoon for heavy exercise.`
          : `Air is ${band.label} (${naqi}). Great window for family outdoor time and 20-minute cross-ventilation.`;

    return {
      pills,
      rules,
      exampleBriefing,
      hasPurifier,
      hasN95,
      hasCarRecirc,
      hasHumidifier,
    };
  }, [draft, conditions.naqi.index]);

  return (
    <div className="space-y-6">
      {/* Purpose Header */}
      <header className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Household
          </h1>
          <span className="rounded-full border border-line bg-elevated px-2.5 py-0.5 text-[11px] font-medium text-ink-muted">
            {isSoloMode && draft.members.length === 0
              ? 'Solo mode'
              : `${draft.members.length} ${draft.members.length === 1 ? 'member' : 'members'}`}
          </span>
        </div>
        <p className="max-w-2xl text-sm text-ink-muted">
          Add family sensitivities and home gear once. VayuSaathi automatically
          tightens outdoor limits, ventilation alerts, and mask advice across
          the app.
        </p>
      </header>

      {/* Main 8 / 4 Split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Live "How Your Advice Is Tuned" Rail (Top on mobile, sticky right column on desktop) */}
        <aside className="order-1 space-y-4 lg:order-2 lg:col-span-4">
          <section
            aria-labelledby="live-tuning-heading"
            className="space-y-4 rounded-3xl border border-line bg-card p-5 lg:sticky lg:top-24"
          >
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-accent-text" />
              <h2
                id="live-tuning-heading"
                className="font-display text-base font-bold text-ink"
              >
                How Your Advice Is Tuned
              </h2>
            </div>

            {activeTuning.pills.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {activeTuning.pills.map((pill) => (
                  <span
                    key={pill}
                    className="rounded-full border border-accent/35 bg-accent/15 px-2.5 py-0.5 text-[11px] font-semibold text-accent-text"
                  >
                    {pill}
                  </span>
                ))}
              </div>
            )}

            <ul className="space-y-1.5 text-xs text-ink-muted">
              {activeTuning.rules.map((rule) => (
                <li key={rule} className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                  <span>{rule}</span>
                </li>
              ))}
            </ul>

            <div className="rounded-2xl border border-line bg-elevated/70 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Example Today Briefing
              </p>
              <p className="mt-1.5 text-xs italic leading-relaxed text-ink">
                &ldquo;{activeTuning.exampleBriefing}&rdquo;
              </p>
            </div>

            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleSave()}
                className="w-full rounded-xl bg-accent px-4 py-2.5 text-xs font-semibold text-accent-ink transition hover:opacity-90 disabled:opacity-50"
              >
                {isSaving ? 'Saving...' : 'Save setup & refresh plan'}
              </button>

              {saveNotice !== '' && (
                <p role="status" className="text-xs font-medium text-emerald-500">
                  {saveNotice}
                </p>
              )}
              {errorMessage !== '' && (
                <p role="alert" className="text-xs font-medium text-rose-500">
                  {errorMessage}
                </p>
              )}

              <button
                type="button"
                onClick={onGoToDayPlan}
                className="block w-full pt-1 text-left text-xs font-semibold text-accent-text hover:underline"
              >
                Manage daily habits in Day Plan →
              </button>
            </div>
          </section>
        </aside>

        {/* Left 8-col Setup Cards */}
        <div className="order-2 space-y-6 lg:order-1 lg:col-span-8">
          {/* Card 1: People & Sensitivities */}
          <section
            aria-labelledby="people-sensitivities-heading"
            className="space-y-4 rounded-3xl border border-line bg-card p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-accent-text" />
                  <h2
                    id="people-sensitivities-heading"
                    className="font-display text-lg font-bold text-ink"
                  >
                    People &amp; Sensitivities
                  </h2>
                </div>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Children, seniors, and anyone with asthma or allergies receive
                  tighter NAQI alerts.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setIsAddPersonOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink transition hover:opacity-90"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>+ Add Person</span>
              </button>
            </div>

            {draft.members.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-line bg-elevated/40 p-5 text-xs text-ink-muted">
                No household members added yet. Tap{' '}
                <strong className="text-ink">+ Add Person</strong> to add family
                members, kids, or parents.
              </div>
            ) : (
              <div className="space-y-3">
                {draft.members.map((member) => {
                  const activeConds = member.conditions.filter(
                    (c) => c !== 'none',
                  );
                  const memberRoutines = member.routines ?? [];
                  return (
                    <article
                      key={member.id}
                      className="space-y-3 rounded-2xl border border-line bg-elevated/55 p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-display text-sm font-bold text-ink sm:text-base">
                              {member.name}
                            </h3>
                            <span className="rounded-full border border-line bg-card px-2.5 py-0.5 text-[11px] font-medium text-ink-muted">
                              {formatRelationshipLabel(member.relationship)} ·{' '}
                              {member.age_group}
                            </span>
                          </div>

                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {activeConds.length === 0 ? (
                              <span className="rounded-full border border-line bg-card px-2 py-0.5 text-[11px] text-ink-muted">
                                No listed sensitivities
                              </span>
                            ) : (
                              activeConds.map((c) => (
                                <span
                                  key={c}
                                  className="status-badge-moderate rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
                                >
                                  {CONDITION_OPTIONS.find((o) => o.value === c)
                                    ?.label ?? c}
                                </span>
                              ))
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          aria-label={`Remove ${member.name}`}
                          onClick={() => handleRemoveMember(member.id)}
                          className="rounded-xl border border-line bg-card p-1.5 text-ink-muted transition hover:border-rose-500/40 hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {/* Commute selector pills */}
                      <div className="space-y-1">
                        <span className="text-[11px] font-medium text-ink-muted">
                          Commute mode
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {COMMUTE_OPTIONS.map((opt) => {
                            const selected = member.commute_mode === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                aria-pressed={selected}
                                onClick={() =>
                                  handleUpdateMemberCommute(
                                    member.id,
                                    opt.value,
                                  )
                                }
                                className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                                  selected
                                    ? 'border-accent bg-accent/15 text-accent-text'
                                    : 'border-line bg-card text-ink-muted hover:text-ink'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Per-member routines */}
                      <div className="space-y-2 border-t border-line pt-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-ink-muted">
                            Personal routines
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setRoutineMemberId(
                                routineMemberId === member.id ? null : member.id,
                              )
                            }
                            className="text-[11px] font-semibold text-accent-text hover:underline"
                          >
                            + Add routine for {member.name}
                          </button>
                        </div>

                        {memberRoutines.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {memberRoutines.map((r) => (
                              <span
                                key={r.id}
                                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card px-2.5 py-1 text-[11px] text-ink"
                              >
                                {r.name} · {format12HourTime(r.preferred_time)}{' '}
                                ({r.day_type})
                                <button
                                  type="button"
                                  aria-label={`Remove routine ${r.name}`}
                                  onClick={() =>
                                    handleRemoveMemberRoutine(member.id, r.id)
                                  }
                                  className="text-ink-muted hover:text-rose-500"
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        )}

                        {routineMemberId === member.id && (
                          <div className="grid grid-cols-1 gap-2 rounded-xl border border-line bg-card p-3 sm:grid-cols-12">
                            <input
                              type="text"
                              value={routineName}
                              onChange={(e) => setRoutineName(e.target.value)}
                              placeholder="e.g. After-school play"
                              className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink sm:col-span-5"
                            />
                            <div
                              role="group"
                              aria-label="Member routine day type"
                              className="inline-flex rounded-lg border border-line bg-elevated p-0.5 sm:col-span-3"
                            >
                              {(['weekday', 'weekend'] as const).map((dt) => (
                                <button
                                  key={dt}
                                  type="button"
                                  onClick={() => setRoutineDayType(dt)}
                                  className={`flex-1 rounded-md px-2 py-1 text-[11px] font-medium capitalize ${
                                    routineDayType === dt
                                      ? 'bg-accent text-accent-ink'
                                      : 'text-ink-muted'
                                  }`}
                                >
                                  {dt}
                                </button>
                              ))}
                            </div>
                            <input
                              type="time"
                              min="05:00"
                              max="21:00"
                              value={routineTime}
                              onChange={(e) => setRoutineTime(e.target.value)}
                              className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink sm:col-span-2"
                            />
                            <button
                              type="button"
                              onClick={() => handleAddMemberRoutine(member.id)}
                              className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink sm:col-span-2"
                            >
                              Save routine
                            </button>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Card 2: Home Gear & Protection (2x2 Grid + Collapsible More) */}
          <section
            aria-labelledby="home-gear-heading"
            className="space-y-4 rounded-3xl border border-line bg-card p-5 sm:p-6"
          >
            <div>
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-accent-text" />
                <h2
                  id="home-gear-heading"
                  className="font-display text-lg font-bold text-ink"
                >
                  Home Gear &amp; Protection
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-ink-muted">
                Toggle what you already have at home so guidance fits your
                tools.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[
                {
                  key: 'hepa',
                  label: 'HEPA Air Purifier',
                  detail: 'Scrubs indoor PM2.5 after brief ventilation',
                  active: activeTuning.hasPurifier,
                  Icon: Fan,
                  onToggle: () => toggleIndoorDevice('hepa_purifier'),
                },
                {
                  key: 'n95',
                  label: 'N95 Masks',
                  detail: 'Filters fine particles during bad commutes',
                  active: activeTuning.hasN95,
                  Icon: ShieldCheck,
                  onToggle: () => togglePersonalGear('n95_ffp2_mask'),
                },
                {
                  key: 'car_ac',
                  label: 'Car AC Recirculate',
                  detail: 'Blocks roadside exhaust in traffic',
                  active: activeTuning.hasCarRecirc,
                  Icon: Car,
                  onToggle: () => togglePersonalGear('car_hepa_filter'),
                },
                {
                  key: 'humidifier',
                  label: 'Heater / Humidifier',
                  detail: 'Guides winter dry-air & indoor heating safety',
                  active: activeTuning.hasHumidifier,
                  Icon: Wind,
                  onToggle: () => toggleIndoorDevice('humidifier'),
                },
              ].map((card) => {
                const Icon = card.Icon;
                return (
                  <button
                    key={card.key}
                    type="button"
                    aria-pressed={card.active}
                    onClick={card.onToggle}
                    className={`flex items-start justify-between gap-3 rounded-2xl border p-4 text-left transition ${
                      card.active
                        ? 'border-accent bg-accent/10'
                        : 'border-line bg-elevated/50 hover:border-ink-muted/40'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                          card.active
                            ? 'border-accent/40 bg-accent text-accent-ink'
                            : 'border-line bg-card text-ink-muted'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <div>
                        <p className="text-sm font-bold text-ink">
                          {card.label}
                        </p>
                        <p className="mt-0.5 text-xs text-ink-muted">
                          {card.detail}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                        card.active
                          ? 'border-accent bg-accent text-accent-ink'
                          : 'border-line bg-card text-transparent'
                      }`}
                    >
                      <Check className="h-3 w-3" />
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Collapsible More Equipment & Custom Gear */}
            <div className="border-t border-line pt-3">
              <button
                type="button"
                aria-expanded={showMoreGear}
                onClick={() => setShowMoreGear((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-text hover:underline"
              >
                {showMoreGear ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
                <span>
                  {showMoreGear
                    ? 'Hide additional indoor equipment & cooking sources'
                    : 'More indoor devices, cooking & custom gear'}
                </span>
              </button>

              {showMoreGear && (
                <div className="mt-4 space-y-4">
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-ink-muted">
                      Additional indoor gear
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {INDOOR_DEVICE_OPTIONS.map((opt) => {
                        const active =
                          draft.home_gear.indoor_devices.includes(opt.value);
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={active}
                            onClick={() => toggleIndoorDevice(opt.value)}
                            className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                              active
                                ? 'border-accent bg-accent/15 text-accent-text'
                                : 'border-line bg-elevated text-ink-muted hover:text-ink'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-ink-muted">
                      Additional personal protection
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {PERSONAL_GEAR_OPTIONS.map((opt) => {
                        const active = draft.home_gear.personal_gear.includes(
                          opt.value,
                        );
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={active}
                            onClick={() => togglePersonalGear(opt.value)}
                            className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                              active
                                ? 'border-accent bg-accent/15 text-accent-text'
                                : 'border-line bg-elevated text-ink-muted hover:text-ink'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-ink-muted">
                      Cooking &amp; heating sources
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {HEATING_COOKING_OPTIONS.map((opt) => {
                        const active =
                          draft.home_gear.heating_cooking.includes(opt.value);
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={active}
                            onClick={() => toggleHeatingCooking(opt.value)}
                            className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                              active
                                ? 'border-accent bg-accent/15 text-accent-text'
                                : 'border-line bg-elevated text-ink-muted hover:text-ink'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label
                      htmlFor="custom-gear-input"
                      className="block text-xs font-medium text-ink-muted"
                    >
                      Custom gear
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="custom-gear-input"
                        type="text"
                        value={customGearInput}
                        onChange={(e) => setCustomGearInput(e.target.value)}
                        placeholder="e.g. Bedroom HEPA, Living room monitor"
                        className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-xs text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomGear}
                        className="shrink-0 rounded-xl border border-line bg-elevated px-3.5 py-2 text-xs font-semibold text-ink hover:border-accent/50"
                      >
                        Add gear
                      </button>
                    </div>
                    {draft.home_gear.custom_items.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {draft.home_gear.custom_items.map((item) => (
                          <span
                            key={item}
                            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-elevated px-2.5 py-1 text-xs text-ink"
                          >
                            {item}
                            <button
                              type="button"
                              aria-label={`Remove ${item}`}
                              onClick={() => handleRemoveCustomGear(item)}
                              className="text-ink-muted hover:text-rose-500"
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
            </div>
          </section>

          {/* Card 3: Pets */}
          <section
            aria-labelledby="pets-heading"
            className="space-y-3 rounded-3xl border border-line bg-card p-5 sm:p-6"
          >
            <div className="flex items-center gap-2">
              <PawPrint className="h-4 w-4 text-accent-text" />
              <h2
                id="pets-heading"
                className="font-display text-lg font-bold text-ink"
              >
                Pets
              </h2>
            </div>

            <div
              role="group"
              aria-label="Pets at home"
              className="flex flex-wrap gap-2"
            >
              {PET_CARDS.map((pet) => {
                const active = (draft.lifestyle.pets ?? []).includes(pet.value);
                return (
                  <button
                    key={pet.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => togglePet(pet.value)}
                    className={`inline-flex min-h-[38px] items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'border-accent bg-accent/15 text-accent-text'
                        : 'border-line bg-elevated text-ink-muted hover:text-ink'
                    }`}
                  >
                    <Dog className="h-3.5 w-3.5" />
                    <span>{pet.label}</span>
                  </button>
                );
              })}
            </div>

            <p className="text-xs leading-relaxed text-ink-muted">
              Particulates and exhaust settle close to street level; dogs, cats,
              and birds benefit from shorter curb walks during high-smog hours
              and clean indoor resting zones.
            </p>
          </section>

          {/* Card 4: Daily Check-In & 7-Day Exposure Memory */}
          <ExposureMemoryCard
            userId={userId}
            conditions={conditions}
            memory={memory}
            isAuthenticated={isAuthenticated}
            onCheckInSuccess={onCheckInSuccess}
          />
        </div>
      </div>

      {/* Add Person Modal / Bottom Sheet (zero native <select> elements) */}
      {isAddPersonOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-person-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsAddPersonOpen(false);
            }
          }}
        >
          <div className="max-h-[88dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-line bg-card p-5 text-ink shadow-2xl sm:rounded-3xl sm:p-6">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line sm:hidden" />

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <HeartPulse className="h-4 w-4 text-accent-text" />
                <h2
                  id="add-person-title"
                  className="font-display text-lg font-bold text-ink"
                >
                  Add family member
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close add person modal"
                onClick={() => setIsAddPersonOpen(false)}
                className="rounded-xl border border-line bg-elevated p-1.5 text-ink-muted hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="member-name"
                  className="block text-xs font-medium text-ink-muted"
                >
                  Name or nickname
                </label>
                <input
                  id="member-name"
                  type="text"
                  maxLength={50}
                  value={memberName}
                  onChange={(e) => setMemberName(e.target.value)}
                  placeholder="e.g. Ananya, Dad, Aarav"
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none"
                />
              </div>

              <RelationshipPicker value={memberRel} onChange={setMemberRel} />

              {/* Age group chip grid (custom, no native select) */}
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-ink-muted">
                  Age group
                </span>
                <div
                  role="group"
                  aria-label="Age group"
                  className="flex flex-wrap gap-2"
                >
                  {AGE_GROUP_OPTIONS.map((opt) => {
                    const selected = memberAgeGroup === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setMemberAgeGroup(opt.value)}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                          selected
                            ? 'border-accent bg-accent/15 text-accent-text'
                            : 'border-line bg-elevated text-ink-muted hover:text-ink'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Commute mode chip grid (custom, no native select) */}
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-ink-muted">
                  Commute mode
                </span>
                <div
                  role="group"
                  aria-label="Commute mode"
                  className="flex flex-wrap gap-2"
                >
                  {COMMUTE_OPTIONS.map((opt) => {
                    const selected = memberCommute === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setMemberCommute(opt.value)}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                          selected
                            ? 'border-accent bg-accent/15 text-accent-text'
                            : 'border-line bg-elevated text-ink-muted hover:text-ink'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Multi-select Sensitivities */}
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-ink-muted">
                  Sensitivities &amp; health focus
                </span>
                <div
                  role="group"
                  aria-label="Sensitivities"
                  className="flex flex-wrap gap-1.5"
                >
                  {CONDITION_OPTIONS.map((opt) => {
                    const active = memberConditions.includes(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleMemberCondition(opt.value)}
                        className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                          active
                            ? 'border-accent bg-accent/15 text-accent-text'
                            : 'border-line bg-elevated text-ink-muted hover:text-ink'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2 border-t border-line pt-4">
              <button
                type="button"
                onClick={() => setIsAddPersonOpen(false)}
                className="rounded-xl border border-line bg-elevated px-4 py-2 text-xs font-semibold text-ink-muted hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={memberName.trim() === ''}
                onClick={handleAddMember}
                className="inline-flex items-center gap-1 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink transition hover:opacity-90 disabled:opacity-45"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>+ Add member</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
