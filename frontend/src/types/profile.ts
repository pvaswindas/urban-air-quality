import type {
  IndoorHeatingType,
  LanguageType,
  LifestyleActivity,
  PersonaType,
  SavedPlace,
} from './conditions';

/** Persistent user profile and preferences stored in localStorage. */
export interface UserProfile {
  displayName: string;
  homeCity: string;
  homeLat?: number;
  homeLon?: number;
  homeAdmin1?: string | null;
  onboardingCompleted?: boolean;
  savedCities: string[];
  persona: PersonaType;
  activities: string[];
  customRoutines?: LifestyleActivity[];
  indoorHeating: IndoorHeatingType;
  hasAirPurifier: boolean;
  language: LanguageType;
}

/** Supported top-level routes / views in VayuSaathi. */
export type AppView =
  | 'today'
  | 'plan'
  | 'places'
  | 'household'
  | 'profile'
  | 'privacy'
  | 'terms'
  | 'contact'
  | 'not_found';

/** Active 3-mode location target: Live Location, Saved Place, or Explore Mode. */
export type LocationTarget =
  | {
      kind: 'live';
      lat: number;
      lon: number;
      label: string;
      areaName: string | null;
      city: string;
    }
  | { kind: 'saved_place'; place: SavedPlace }
  | {
      kind: 'explore';
      city: string;
      lat?: number;
      lon?: number;
      label: string;
    };
