import type {
  IndoorHeatingType,
  LanguageType,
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
  indoorHeating: IndoorHeatingType;
  hasAirPurifier: boolean;
  language: LanguageType;
}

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
