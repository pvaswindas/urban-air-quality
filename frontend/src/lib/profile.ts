import type {
  IndoorHeatingType,
  LifestyleActivity,
  PersonaType,
  RelationshipType,
  SyncedProfile,
} from '../types/conditions';
import type { UserProfile } from '../types/profile';

const PROFILE_STORAGE_KEY = 'vayusaathi.profile.v1';
const USER_ID_STORAGE_KEY = 'vayusaathi.user_id.v1';

export const SUGGESTED_ACTIVITIES: readonly string[] = [
  'Morning run',
  'Office commute',
  'School drop-off',
  'Evening walk',
  'Outdoor workout',
];

export const PERSONA_LABELS: Record<PersonaType, string> = {
  general: 'General adult',
  child: 'Child / school-age',
  elderly: 'Senior / elderly',
  asthma_respiratory: 'Asthma / respiratory',
  outdoor_worker: 'Outdoor worker',
  runner_athlete: 'Runner / athlete',
};

export const HEATING_LABELS: Record<IndoorHeatingType, string> = {
  none: 'No indoor heating',
  electric_heater: 'Electric heater',
  angithi_charcoal: 'Angithi / charcoal',
  gas_geyser: 'Gas geyser',
  wood_stove: 'Wood stove / chulha',
};

export const RELATIONSHIP_OPTIONS: ReadonlyArray<{
  value: RelationshipType;
  label: string;
}> = [
  { value: 'partner', label: 'Partner' },
  { value: 'child', label: 'Child' },
  { value: 'father', label: 'Father' },
  { value: 'mother', label: 'Mother' },
  { value: 'grandparent', label: 'Grandparent' },
  { value: 'brother', label: 'Brother' },
  { value: 'sister', label: 'Sister' },
  { value: 'relative', label: 'Relative' },
  { value: 'roommate', label: 'Roommate' },
  { value: 'friend', label: 'Friend' },
  { value: 'colleague', label: 'Colleague' },
  { value: 'caregiver', label: 'Caregiver' },
  { value: 'other', label: 'Other' },
];

/**
 * Formats a RelationshipType enum value into clean consumer-facing title case.
 */
export function formatRelationshipLabel(relationship: string): string {
  if (relationship === 'self') {
    return 'Self';
  }
  if (relationship === 'parent') {
    return 'Parent';
  }
  if (relationship === 'elderly') {
    return 'Grandparent / Senior';
  }
  const found = RELATIONSHIP_OPTIONS.find((opt) => opt.value === relationship);
  return found?.label ?? relationship;
}

/**
 * Returns a fresh default UserProfile without any hardcoded city fallback.
 */
export function getDefaultProfile(): UserProfile {
  return {
    displayName: '',
    homeCity: '',
    onboardingCompleted: false,
    savedCities: [],
    persona: 'general',
    activities: ['Office commute', 'Evening walk'],
    customRoutines: [],
    indoorHeating: 'none',
    hasAirPurifier: false,
    language: 'en',
  };
}

/**
 * Loads the persisted UserProfile from localStorage, or null on first visit.
 */
export function loadSavedProfile(): UserProfile | null {
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw === null) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }
    const defaults = getDefaultProfile();
    const record = parsed as Partial<UserProfile>;
    const homeCity =
      typeof record.homeCity === 'string' ? record.homeCity.trim() : '';
    const hasCompleted =
      record.onboardingCompleted === true || homeCity !== '';
    if (!hasCompleted || homeCity === '') {
      return null;
    }
    return {
      displayName:
        typeof record.displayName === 'string'
          ? record.displayName
          : defaults.displayName,
      homeCity,
      homeLat:
        typeof record.homeLat === 'number' && Number.isFinite(record.homeLat)
          ? record.homeLat
          : undefined,
      homeLon:
        typeof record.homeLon === 'number' && Number.isFinite(record.homeLon)
          ? record.homeLon
          : undefined,
      homeAdmin1:
        typeof record.homeAdmin1 === 'string' ? record.homeAdmin1 : null,
      onboardingCompleted: true,
      savedCities: Array.isArray(record.savedCities)
        ? record.savedCities.filter((c): c is string => typeof c === 'string')
        : [],
      persona: record.persona ?? defaults.persona,
      activities: Array.isArray(record.activities)
        ? record.activities
            .filter((a): a is string => typeof a === 'string')
            .slice(0, 5)
        : defaults.activities,
      customRoutines: Array.isArray(record.customRoutines)
        ? (record.customRoutines as LifestyleActivity[])
            .filter(
              (item) =>
                typeof item === 'object' &&
                item !== null &&
                typeof item.id === 'string' &&
                typeof item.name === 'string' &&
                item.name.trim() !== '',
            )
            .slice(0, 8)
        : [],
      indoorHeating: record.indoorHeating ?? defaults.indoorHeating,
      hasAirPurifier:
        typeof record.hasAirPurifier === 'boolean'
          ? record.hasAirPurifier
          : defaults.hasAirPurifier,
      language: 'en',
    };
  } catch {
    return null;
  }
}

/**
 * Persists the UserProfile to localStorage.
 */
export function saveProfile(profile: UserProfile): void {
  try {
    window.localStorage.setItem(
      PROFILE_STORAGE_KEY,
      JSON.stringify({
        ...profile,
        onboardingCompleted:
          profile.onboardingCompleted ?? profile.homeCity.trim() !== '',
      }),
    );
  } catch {
    // Ignore storage quota or privacy-mode errors gracefully.
  }
}

/**
 * Clears the saved UserProfile and returns a clean default profile.
 */
export function resetProfile(): UserProfile {
  try {
    window.localStorage.removeItem(PROFILE_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
  return getDefaultProfile();
}

/**
 * Returns a stable high-entropy anonymous device UUID persisted in localStorage.
 */
export function getOrCreateUserId(): string {
  try {
    const existing = window.localStorage.getItem(USER_ID_STORAGE_KEY);
    if (existing !== null && /^[a-zA-Z0-9_-]{24,64}$/.test(existing)) {
      return existing;
    }
    const generated = crypto.randomUUID();
    window.localStorage.setItem(USER_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return crypto.randomUUID();
  }
}

/**
 * Generates and persists a fresh anonymous guest UUID (used after migration or sign-out).
 */
export function rotateUserId(): string {
  const generated = crypto.randomUUID();
  try {
    window.localStorage.setItem(USER_ID_STORAGE_KEY, generated);
  } catch {
    // Ignore storage quota or privacy-mode errors gracefully.
  }
  return generated;
}

/**
 * Converts a local UserProfile into the backend SyncedProfile schema.
 */
export function toSyncedProfile(profile: UserProfile): SyncedProfile {
  const trimmedName = profile.displayName.trim();
  return {
    display_name: trimmedName !== '' ? trimmedName.slice(0, 60) : null,
    home_city: profile.homeCity,
    saved_cities: profile.savedCities.slice(0, 8),
    persona: profile.persona,
    activities: profile.activities.slice(0, 5),
    indoor_heating: profile.indoorHeating,
    has_air_purifier: profile.hasAirPurifier,
    language: profile.language,
  };
}
