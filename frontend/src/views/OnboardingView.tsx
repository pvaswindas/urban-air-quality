import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Car,
  Check,
  Clock,
  Crosshair,
  Dog,
  Fan,
  HeartPulse,
  MapPin,
  Shield,
  Sparkles,
  Sun,
  Users,
} from 'lucide-react';
import { LocationAutocomplete } from '../components/LocationAutocomplete';
import {
  createSavedPlace,
  reverseGeocode,
  saveAccountSetup,
} from '../lib/api';
import { useAuth } from '../lib/auth';
import type {
  AccountResponse,
  HealthConditionType,
  HouseholdMember,
  IndoorDeviceType,
  LanguageType,
  LifestyleActivity,
  LivingSetupType,
  LocationCandidate,
  PersonaType,
  PersonalGearType,
  PetType,
  SavedPlace,
  UserSetup,
} from '../types/conditions';
import type { UserProfile } from '../types/profile';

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

interface OnboardingViewProps {
  initialLanguage: LanguageType;
  initialProfile: UserProfile;
  existingPlaces: SavedPlace[];
  onComplete: (payload: WelcomeCompletionPayload) => void;
  onSkipToGuest: () => void;
}

type SensitivityTag =
  | 'asthma'
  | 'senior'
  | 'child'
  | 'allergies'
  | 'heart'
  | 'pet_dog'
  | 'none';

type GearTag = 'hepa' | 'n95' | 'car_ac';

type HabitId =
  | 'morning_walk'
  | 'commute'
  | 'evening_play'
  | 'indoor_vent';

const QUICK_CITY_PICKS: ReadonlyArray<{
  city: string;
  admin1: string;
  lat: number;
  lon: number;
}> = [
  { city: 'Delhi', admin1: 'Delhi', lat: 28.6139, lon: 77.209 },
  { city: 'Mumbai', admin1: 'Maharashtra', lat: 19.076, lon: 72.8777 },
  { city: 'Bengaluru', admin1: 'Karnataka', lat: 12.9716, lon: 77.5946 },
  { city: 'Pune', admin1: 'Maharashtra', lat: 18.5204, lon: 73.8567 },
];

const SENSITIVITY_OPTIONS: ReadonlyArray<{
  id: SensitivityTag;
  label: string;
}> = [
  { id: 'asthma', label: 'Asthma / Breathing' },
  { id: 'senior', label: 'Senior (60+)' },
  { id: 'child', label: 'Young Child' },
  { id: 'allergies', label: 'Allergies' },
  { id: 'heart', label: 'Heart Condition' },
  { id: 'pet_dog', label: 'Dog / Outdoor Pet' },
  { id: 'none', label: 'None' },
];

const GEAR_OPTIONS: ReadonlyArray<{
  id: GearTag;
  label: string;
  detail: string;
  Icon: typeof Fan;
}> = [
  {
    id: 'hepa',
    label: 'HEPA Air Purifier',
    detail: 'Indoor filtration & high-mode triggers',
    Icon: Fan,
  },
  {
    id: 'n95',
    label: 'N95 Masks',
    detail: 'Commute & peak-hour mask tiers',
    Icon: Shield,
  },
  {
    id: 'car_ac',
    label: 'Car AC Recirculate',
    detail: 'Cabin air reminders in traffic',
    Icon: Car,
  },
];

const HABIT_CARDS: ReadonlyArray<{
  id: HabitId;
  name: string;
  title: string;
  timeLabel: string;
  preferredTime: string;
  endTime: string;
  durationMin: number;
  outdoor: boolean;
  note: string;
}> = [
  {
    id: 'morning_walk',
    name: 'Morning Walk',
    title: 'Morning Walk · 6:30 AM',
    timeLabel: '6:30 – 7:15 AM',
    preferredTime: '06:30',
    endTime: '07:15',
    durationMin: 45,
    outdoor: true,
    note: 'Checks morning inversion haze and flags when afternoon is safer.',
  },
  {
    id: 'commute',
    name: 'Office / School Commute',
    title: 'Office / School Commute · 9:00 AM',
    timeLabel: '9:00 – 10:00 AM',
    preferredTime: '09:00',
    endTime: '10:00',
    durationMin: 60,
    outdoor: true,
    note: 'Gives practical transit & N95 mask steps when you cannot shift.',
  },
  {
    id: 'evening_play',
    name: 'Evening Walk / Kids Play',
    title: 'Evening Walk / Kids Play · 5:30 PM',
    timeLabel: '5:30 – 6:15 PM',
    preferredTime: '17:30',
    endTime: '18:15',
    durationMin: 45,
    outdoor: true,
    note: 'Best window: 3:00 PM when afternoon wind disperses haze cleanly.',
  },
  {
    id: 'indoor_vent',
    name: 'Indoor Ventilation',
    title: 'Indoor Ventilation · Afternoon',
    timeLabel: '3:00 – 3:20 PM',
    preferredTime: '15:00',
    endTime: '15:20',
    durationMin: 20,
    outdoor: false,
    note: 'Best window: 3:00 PM for brief 20-minute cross-ventilation.',
  },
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

/**
 * 3-step (~30-second) interactive VayuSaathi v2 Onboarding View with:
 * - Minimal TopBar (VayuSaathi wordmark + "Skip to Guest Mode")
 * - Desktop 7/5 split with clickable step tabs & sticky Live Briefing Preview
 * - Mobile 3-segment progress bar & fixed bottom action bar
 */
export function OnboardingView({
  initialLanguage,
  initialProfile,
  existingPlaces,
  onComplete,
  onSkipToGuest,
}: OnboardingViewProps): JSX.Element {
  const { isAuthEnabled, isAuthenticated, userDisplayName, signInWithGoogle, getAuthHeaders } =
    useAuth();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [chosenLocation, setChosenLocation] = useState<ChosenLocation | null>(
    null,
  );
  const [searchText, setSearchText] = useState<string>('');
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [locationNotice, setLocationNotice] = useState<string>('');

  const [sensitivities, setSensitivities] = useState<SensitivityTag[]>(['none']);
  const [gear, setGear] = useState<GearTag[]>([]);
  const [selectedHabits, setSelectedHabits] = useState<HabitId[]>([]);

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string>('');

  const handleUseGps = (): void => {
    if (!('geolocation' in navigator)) {
      setLocationNotice(
        'Live GPS is unavailable here. Search or pick a city below.',
      );
      return;
    }
    setIsLocating(true);
    setLocationNotice('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lon = Number(pos.coords.longitude.toFixed(5));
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
            setSearchText(rev.area_name ? `${rev.area_name}, ${rev.city}` : rev.city);
            setStep(2);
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
            setSearchText('Current Location');
            setStep(2);
          })
          .finally(() => setIsLocating(false));
      },
      () => {
        setIsLocating(false);
        setLocationNotice(
          'Location access was denied. Pick a quick city or search below.',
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
    setSearchText(
      candidate.area_name
        ? `${candidate.area_name}, ${candidate.name}`
        : candidate.name,
    );
  };

  const handlePickQuickCity = (pick: (typeof QUICK_CITY_PICKS)[number]): void => {
    setLocationNotice('');
    setChosenLocation({
      lat: pick.lat,
      lon: pick.lon,
      city: pick.city,
      areaName: null,
      admin1: pick.admin1,
      source: 'search',
    });
    setSearchText(`${pick.city}, ${pick.admin1}`);
  };

  const toggleSensitivity = (tag: SensitivityTag): void => {
    if (tag === 'none') {
      setSensitivities(['none']);
      return;
    }
    setSensitivities((prev) => {
      const clean = prev.filter((t) => t !== 'none');
      if (clean.includes(tag)) {
        const next = clean.filter((t) => t !== tag);
        return next.length > 0 ? next : ['none'];
      }
      return [...clean, tag];
    });
  };

  const toggleGear = (tag: GearTag): void => {
    setGear((prev) =>
      prev.includes(tag) ? prev.filter((g) => g !== tag) : [...prev, tag],
    );
  };

  const toggleHabit = (id: HabitId): void => {
    setSelectedHabits((prev) =>
      prev.includes(id) ? prev.filter((h) => h !== id) : [...prev, id],
    );
  };

  // Live Preview synthesis
  const livePreview = useMemo(() => {
    const placeName =
      chosenLocation !== null ? formatChosenPlace(chosenLocation) : 'Your area';
    const activeSensLabels = sensitivities
      .filter((s) => s !== 'none')
      .map(
        (s) => SENSITIVITY_OPTIONS.find((opt) => opt.id === s)?.label ?? s,
      );
    const activeGearLabels = gear.map(
      (g) => GEAR_OPTIONS.find((opt) => opt.id === g)?.label ?? g,
    );
    const tuningPills = [...activeSensLabels, ...activeGearLabels];

    const hasSensitive = activeSensLabels.length > 0;
    const hasHepa = gear.includes('hepa');
    const hasN95 = gear.includes('n95');

    const carryChips = [
      hasN95 || hasSensitive ? 'N95 Mask' : 'Check Air First',
      'Best Window: 3:00 PM',
      hasHepa ? 'HEPA High' : 'Shut Windows',
    ];

    const sampleQuote = hasSensitive
      ? `Tighter thresholds active for ${activeSensLabels.slice(0, 2).join(' & ')} in ${placeName}. Shift outdoor walks to 3:00 PM${hasHepa ? ' and run HEPA after brief airing' : ''}.`
      : `Daily air check tuned for ${placeName}. We highlight today's cleanest 3:00 PM window and exact precautions for your selected habits.`;

    return {
      placeName,
      tuningPills,
      carryChips,
      sampleQuote,
    };
  }, [chosenLocation, sensitivities, gear]);

  const handleFinish = async (): Promise<void> => {
    const targetLocation: ChosenLocation = chosenLocation ?? {
      lat: 12.9716,
      lon: 77.5946,
      city: 'Bengaluru',
      areaName: null,
      admin1: 'Karnataka',
      source: 'search',
    };

    setIsSubmitting(true);
    setSubmitError('');

    const hasAsthma = sensitivities.includes('asthma');
    const hasAllergy = sensitivities.includes('allergies');
    const hasHeart = sensitivities.includes('heart');
    const hasChild = sensitivities.includes('child');
    const hasSenior = sensitivities.includes('senior');
    const hasPet = sensitivities.includes('pet_dog');

    const sharedConditions: HealthConditionType[] = [];
    if (hasAsthma) sharedConditions.push('asthma');
    if (hasAllergy) sharedConditions.push('allergies_sinusitis');
    if (hasHeart) sharedConditions.push('heart_condition');
    if (sharedConditions.length === 0) sharedConditions.push('none');

    const members: HouseholdMember[] = [];
    if (hasChild) {
      members.push({
        id: 'm-child',
        name: 'Child',
        relationship: 'child',
        age_group: 'child',
        conditions: sharedConditions,
        daily_role: 'school_student',
        commute_mode: 'school_bus',
      });
    }
    if (hasSenior) {
      members.push({
        id: 'm-senior',
        name: 'Parents / Senior',
        relationship: 'mother',
        age_group: 'senior',
        conditions: sharedConditions,
        daily_role: 'retired',
        commute_mode: 'none',
      });
    }
    if (!hasChild && !hasSenior && sharedConditions[0] !== 'none') {
      members.push({
        id: 'm-self',
        name: (userDisplayName ?? initialProfile.displayName).trim() || 'Me',
        relationship: 'self',
        age_group: 'adult',
        conditions: sharedConditions,
        daily_role: 'office_commuter',
        commute_mode: gear.includes('car_ac') ? 'car_ac' : 'none',
      });
    }

    const livingSetup: LivingSetupType =
      hasChild && hasSenior
        ? 'kids_and_parents'
        : hasChild
          ? 'with_kids'
          : hasSenior
            ? 'with_elderly'
            : 'alone';

    const indoorDevices: IndoorDeviceType[] = gear.includes('hepa')
      ? ['hepa_purifier']
      : [];
    const personalGear: PersonalGearType[] = [
      ...(gear.includes('n95') ? (['n95_ffp2_mask'] as const) : []),
      ...(gear.includes('car_ac') ? (['car_hepa_filter'] as const) : []),
    ];
    const pets: PetType[] = hasPet ? ['dog'] : [];

    const activities: LifestyleActivity[] = HABIT_CARDS.filter((h) =>
      selectedHabits.includes(h.id),
    ).map((h) => ({
      id: `onboard-${h.id}`,
      name: h.name,
      preferred_time: h.preferredTime,
      end_time: h.endTime,
      duration_min: h.durationMin,
      intensity: h.outdoor ? 'moderate' : 'low',
      outdoor: h.outdoor,
      day_type: 'daily',
      member_name: null,
    }));

    const persona: PersonaType = hasAsthma
      ? 'asthma_respiratory'
      : hasSenior
        ? 'elderly'
        : hasChild
          ? 'child'
          : 'general';

    const resolvedName =
      (userDisplayName ?? initialProfile.displayName).trim() || null;

    const setupPayload: UserSetup = {
      display_name: resolvedName,
      language: initialLanguage,
      members,
      home_gear: {
        indoor_devices: indoorDevices,
        personal_gear: personalGear,
        heating_cooking: [],
        custom_items: [],
      },
      lifestyle: {
        living_setup: livingSetup,
        pets,
        work_mode: 'office',
        commute_mode: gear.includes('car_ac') ? 'car_ac' : 'none',
        wake_time: '06:30',
        sleep_time: '22:30',
        activities,
      },
      saved_places: existingPlaces,
    };

    const hasPersonalizedSetup =
      members.length > 0 ||
      indoorDevices.length > 0 ||
      personalGear.length > 0 ||
      pets.length > 0 ||
      activities.length > 0;

    try {
      const headers = await getAuthHeaders();
      let updatedPlaces = existingPlaces;
      if (existingPlaces.length === 0 && hasPersonalizedSetup) {
        updatedPlaces = await createSavedPlace(headers, {
          label: 'Home',
          category: 'home',
          city: targetLocation.city,
          area_name: targetLocation.areaName,
          lat: targetLocation.lat,
          lon: targetLocation.lon,
          is_default: true,
        });
      }
      const accountResponse = await saveAccountSetup(headers, {
        ...setupPayload,
        saved_places: updatedPlaces,
      });
      onComplete({
        location: targetLocation,
        setup: accountResponse.setup ?? {
          ...setupPayload,
          saved_places: updatedPlaces,
        },
        accountResponse,
        savedPlaces: updatedPlaces,
        persona,
        hasAirPurifier: gear.includes('hepa'),
        displayName: resolvedName ?? '',
      });
    } catch (err: unknown) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Could not save your setup right now. Try again or Skip to Guest Mode.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderLivePreviewPanel = (compact = false): JSX.Element => (
    <section
      aria-label="Live Briefing Preview"
      className={`rounded-3xl border border-line bg-card ${
        compact ? 'space-y-3 p-4 lg:hidden' : 'space-y-4 p-6 lg:sticky lg:top-8'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-accent-text" />
          <h2 className="font-display text-sm font-bold text-ink sm:text-base">
            How Your Today Briefing Will Look
          </h2>
        </div>
        <span className="rounded-full border border-line bg-elevated px-2.5 py-0.5 text-[11px] font-semibold text-ink-muted">
          Live preview
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-full border border-accent/35 bg-accent/15 px-2.5 py-0.5 text-[11px] font-semibold text-accent-text">
          <MapPin className="h-3 w-3" />
          {livePreview.placeName}
        </span>
        {livePreview.tuningPills.map((pill) => (
          <span
            key={pill}
            className="rounded-full border border-line bg-elevated px-2.5 py-0.5 text-[11px] font-medium text-ink"
          >
            {pill}
          </span>
        ))}
      </div>

      <div className="rounded-2xl border border-line bg-elevated/70 p-3.5 text-xs leading-relaxed text-ink">
        &ldquo;{livePreview.sampleQuote}&rdquo;
      </div>

      {!compact && (
        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
            Carry &amp; Care Strip Preview
          </p>
          <div className="flex flex-wrap gap-1.5">
            {livePreview.carryChips.map((chip) => (
              <span
                key={chip}
                className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink"
              >
                <Check className="h-3 w-3 text-emerald-500" />
                {chip}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      className="fixed inset-0 z-50 flex flex-col overflow-x-hidden overflow-y-auto bg-surface text-ink"
    >
      {/* Minimal Top Bar */}
      <header className="border-b border-line bg-surface/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent font-display text-xs font-extrabold text-accent-ink"
            >
              VS
            </span>
            <span className="font-display text-base font-bold tracking-tight text-ink">
              VayuSaathi
            </span>
          </div>

          <div className="flex items-center gap-2">
            {isAuthEnabled && !isAuthenticated && (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="hidden rounded-full border border-line bg-card px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-accent/50 sm:inline-flex"
              >
                Sign in with Google
              </button>
            )}
            <button
              type="button"
              onClick={onSkipToGuest}
              className="rounded-full border border-line bg-card px-3.5 py-1.5 text-xs font-semibold text-ink-muted transition hover:border-accent/50 hover:text-ink"
            >
              Skip to Guest Mode
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-5 pb-28 sm:px-6 sm:pt-8 lg:pb-12">
        {/* Mobile Compact Progress Header */}
        <div className="mb-5 space-y-2 lg:hidden">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-ink-muted">
            <span>STEP {step} OF 3</span>
            <span>Takes ~30 seconds</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className={`h-1.5 rounded-full transition-colors ${
                  idx <= step ? 'bg-accent' : 'bg-elevated'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Desktop 7 / 5 Split */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left 7 Columns: Interactive 3-Step Card */}
          <div className="space-y-5 rounded-3xl border border-line bg-card p-5 sm:p-7 lg:col-span-7">
            {/* Desktop Clickable Step Tabs */}
            <div className="hidden items-center justify-between gap-2 border-b border-line pb-4 lg:flex">
              <div
                role="tablist"
                aria-label="Onboarding steps"
                className="flex items-center gap-1.5"
              >
                {(
                  [
                    { id: 1, label: '1. Location' },
                    { id: 2, label: '2. Household & Gear' },
                    { id: 3, label: '3. Daily Habits' },
                  ] as const
                ).map((tab) => {
                  const active = step === tab.id;
                  const disabled = tab.id > 1 && chosenLocation === null;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      disabled={disabled}
                      onClick={() => setStep(tab.id)}
                      className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                        active
                          ? 'bg-accent text-accent-ink'
                          : 'bg-elevated text-ink-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-45'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
              <span className="text-[11px] font-medium text-ink-muted">
                Takes ~30 seconds
              </span>
            </div>

            {/* Step 1: Location */}
            {step === 1 && (
              <section className="space-y-5">
                <div className="space-y-1">
                  <h1
                    id="onboarding-title"
                    className="font-display text-xl font-bold text-ink sm:text-2xl"
                  >
                    Where should we check air first?
                  </h1>
                  <p className="text-xs leading-relaxed text-ink-muted sm:text-sm">
                    Use your live GPS or choose an Indian city to load local
                    sensors and clean windows.
                  </p>
                </div>

                {/* Live GPS Card */}
                <button
                  type="button"
                  disabled={isLocating}
                  onClick={handleUseGps}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl border border-accent/45 bg-accent/15 p-4 text-left transition hover:bg-accent/20 disabled:opacity-60"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-ink">
                      <Crosshair className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="font-display text-sm font-bold text-ink">
                        {isLocating
                          ? 'Detecting live location...'
                          : 'Use My Live Location (GPS)'}
                      </p>
                      <p className="text-xs text-ink-muted">
                        Checks the nearest ground sensor automatically
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-accent-text" />
                </button>

                {locationNotice !== '' && (
                  <p
                    role="status"
                    className="status-badge-moderate rounded-xl border px-3 py-2 text-xs"
                  >
                    {locationNotice}
                  </p>
                )}

                {/* Backup City Search */}
                <LocationAutocomplete
                  id="welcome-location-search"
                  label="Or search your city or neighborhood"
                  labelClassName="block text-xs font-medium text-ink-muted"
                  placeholder="Search Pune, Delhi, Kochi, Mumbai..."
                  value={searchText}
                  onValueChange={setSearchText}
                  onSelect={handleSelectCandidate}
                  inputClassName="mt-1 w-full rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none"
                />

                {/* 4 Quick-Pick City Pills */}
                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                    Quick-pick cities
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {QUICK_CITY_PICKS.map((pick) => {
                      const selected =
                        chosenLocation?.city === pick.city &&
                        chosenLocation.areaName === null;
                      return (
                        <button
                          key={pick.city}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => handlePickQuickCity(pick)}
                          className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                            selected
                              ? 'border-accent bg-accent text-accent-ink'
                              : 'border-line bg-elevated text-ink hover:border-accent/45'
                          }`}
                        >
                          {pick.city}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>
            )}

            {/* Step 2: Household & Gear */}
            {step === 2 && (
              <section className="space-y-5">
                <div className="space-y-1">
                  <h1
                    id="onboarding-title"
                    className="font-display text-xl font-bold text-ink sm:text-2xl"
                  >
                    Who are we looking out for?
                  </h1>
                  <p className="text-xs leading-relaxed text-ink-muted sm:text-sm">
                    Select anyone with extra sensitivity and any home protection
                    you already use.
                  </p>
                </div>

                {/* Sensitivities & Pets Chips */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-ink-muted">
                    <HeartPulse className="h-3.5 w-3.5 text-accent-text" />
                    <span>Sensitivities &amp; household care</span>
                  </div>
                  <div
                    role="group"
                    aria-label="Household sensitivities"
                    className="flex flex-wrap gap-2"
                  >
                    {SENSITIVITY_OPTIONS.map((opt) => {
                      const active = sensitivities.includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleSensitivity(opt.id)}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                            active
                              ? 'border-accent bg-accent/15 text-accent-text'
                              : 'border-line bg-elevated text-ink-muted hover:text-ink'
                          }`}
                        >
                          {opt.id === 'pet_dog' && <Dog className="h-3.5 w-3.5" />}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Home Gear Toggles */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-ink-muted">
                    <Users className="h-3.5 w-3.5 text-accent-text" />
                    <span>Home gear &amp; protection</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    {GEAR_OPTIONS.map((opt) => {
                      const active = gear.includes(opt.id);
                      const Icon = opt.Icon;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleGear(opt.id)}
                          className={`flex flex-col justify-between gap-2 rounded-2xl border p-3.5 text-left transition ${
                            active
                              ? 'border-accent bg-accent/15'
                              : 'border-line bg-elevated/55 hover:border-ink-muted/40'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <Icon className="h-4 w-4 text-accent-text" />
                            {active && (
                              <Check className="h-3.5 w-3.5 text-accent-text" />
                            )}
                          </div>
                          <div>
                            <p className="text-xs font-bold text-ink">
                              {opt.label}
                            </p>
                            <p className="mt-0.5 text-[11px] leading-snug text-ink-muted">
                              {opt.detail}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Compact live preview box on mobile */}
                {renderLivePreviewPanel(true)}
              </section>
            )}

            {/* Step 3: Daily Habits */}
            {step === 3 && (
              <section className="space-y-5">
                <div className="space-y-1">
                  <h1
                    id="onboarding-title"
                    className="font-display text-xl font-bold text-ink sm:text-2xl"
                  >
                    Which daily habits should we check?
                  </h1>
                  <p className="text-xs leading-relaxed text-ink-muted sm:text-sm">
                    Pick routines you care about today. All timings stay between
                    5:00 AM and 9:00 PM.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {HABIT_CARDS.map((habit) => {
                    const active = selectedHabits.includes(habit.id);
                    return (
                      <button
                        key={habit.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleHabit(habit.id)}
                        className={`flex flex-col justify-between gap-2 rounded-2xl border p-4 text-left transition ${
                          active
                            ? 'border-accent bg-accent/15'
                            : 'border-line bg-elevated/55 hover:border-ink-muted/40'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-semibold text-accent-text">
                            {habit.outdoor ? (
                              <Clock className="h-3.5 w-3.5" />
                            ) : (
                              <Sun className="h-3.5 w-3.5" />
                            )}
                            <span>{habit.timeLabel}</span>
                          </div>
                          <span
                            className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                              active
                                ? 'border-accent bg-accent text-accent-ink'
                                : 'border-line bg-card text-transparent'
                            }`}
                          >
                            <Check className="h-3 w-3" />
                          </span>
                        </div>
                        <div>
                          <p className="font-display text-sm font-bold text-ink">
                            {habit.title}
                          </p>
                          <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                            {habit.note}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {submitError !== '' && (
              <p
                role="alert"
                className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-500"
              >
                {submitError}
              </p>
            )}

            {/* Desktop Footer Navigation */}
            <div className="hidden items-center justify-between gap-3 border-t border-line pt-4 lg:flex">
              {step > 1 ? (
                <button
                  type="button"
                  onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-elevated px-4 py-2 text-xs font-semibold text-ink hover:border-accent/50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Back</span>
                </button>
              ) : (
                <span className="text-xs text-ink-muted">
                  {chosenLocation !== null
                    ? `Selected: ${formatChosenPlace(chosenLocation)}`
                    : 'Choose a city or tap GPS to continue'}
                </span>
              )}

              {step < 3 ? (
                <button
                  type="button"
                  disabled={step === 1 && chosenLocation === null}
                  onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-5 py-2.5 text-xs font-semibold text-accent-ink transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <span>Continue</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void handleFinish()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-5 py-2.5 text-xs font-semibold text-accent-ink transition hover:opacity-90 disabled:opacity-50"
                >
                  <span>
                    {isSubmitting
                      ? 'Building your dashboard...'
                      : 'Finish & Open Dashboard'}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Right 5 Columns: Sticky Live Briefing Preview (Desktop) */}
          <div className="hidden lg:col-span-5 lg:block">
            {renderLivePreviewPanel(false)}
          </div>
        </div>
      </main>

      {/* Mobile Fixed Bottom Action Bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur-xl lg:hidden">
        <div className="mx-auto flex max-w-lg items-center gap-2.5">
          {step > 1 && (
            <button
              type="button"
              onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
              className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-line bg-card px-4 py-2 text-xs font-semibold text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back</span>
            </button>
          )}

          {step < 3 ? (
            <button
              type="button"
              disabled={step === 1 && chosenLocation === null}
              onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink disabled:cursor-not-allowed disabled:opacity-45"
            >
              <span>Continue</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => void handleFinish()}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink disabled:opacity-50"
            >
              <span>
                {isSubmitting ? 'Saving...' : 'Finish & Open Dashboard'}
              </span>
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
