import type {
  IndoorHeatingType,
  LanguageType,
  PersonaType,
} from '../types/conditions';
import type { UserProfile } from '../types/profile';

const PROFILE_STORAGE_KEY = 'vayusaathi.profile.v1';

export const DEFAULT_SAVED_CITIES: readonly string[] = [
  'Delhi',
  'Shimla',
  'Kozhikode',
  'Bengaluru',
];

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

export const LANGUAGE_LABELS: Record<LanguageType, string> = {
  en: 'EN',
  hi: 'हिं',
  hinglish: 'Hinglish',
};

/**
 * Returns a fresh default UserProfile.
 */
export function getDefaultProfile(): UserProfile {
  return {
    displayName: '',
    homeCity: 'Delhi',
    savedCities: [...DEFAULT_SAVED_CITIES],
    persona: 'general',
    activities: ['Office commute', 'Evening walk'],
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
    return {
      displayName:
        typeof record.displayName === 'string'
          ? record.displayName
          : defaults.displayName,
      homeCity:
        typeof record.homeCity === 'string' && record.homeCity.trim() !== ''
          ? record.homeCity
          : defaults.homeCity,
      savedCities:
        Array.isArray(record.savedCities) && record.savedCities.length > 0
          ? record.savedCities.filter((c): c is string => typeof c === 'string')
          : defaults.savedCities,
      persona: record.persona ?? defaults.persona,
      activities: Array.isArray(record.activities)
        ? record.activities
            .filter((a): a is string => typeof a === 'string')
            .slice(0, 5)
        : defaults.activities,
      indoorHeating: record.indoorHeating ?? defaults.indoorHeating,
      hasAirPurifier:
        typeof record.hasAirPurifier === 'boolean'
          ? record.hasAirPurifier
          : defaults.hasAirPurifier,
      language: record.language ?? defaults.language,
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
    window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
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
