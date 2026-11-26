import type {
  IndoorHeatingType,
  LanguageType,
  PersonaType,
} from './conditions';

/** Persistent user profile and preferences stored in localStorage. */
export interface UserProfile {
  displayName: string;
  homeCity: string;
  savedCities: string[];
  persona: PersonaType;
  activities: string[];
  indoorHeating: IndoorHeatingType;
  hasAirPurifier: boolean;
  language: LanguageType;
}

/** Active location query target: either a named city or GPS coordinates. */
export type LocationTarget =
  | { kind: 'city'; city: string }
  | { kind: 'coords'; lat: number; lon: number; label: string };
