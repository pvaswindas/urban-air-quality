import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type TemperatureUnit = 'C' | 'F';
export type PrimaryAirScale = 'naqi' | 'pm25';

export interface DisplayPreferences {
  gpsAutoRefresh: boolean;
  tempUnit: TemperatureUnit;
  airScale: PrimaryAirScale;
}

interface PreferencesContextValue extends DisplayPreferences {
  setGpsAutoRefresh: (enabled: boolean) => void;
  setTempUnit: (unit: TemperatureUnit) => void;
  setAirScale: (scale: PrimaryAirScale) => void;
  resetDisplayPreferences: () => void;
  formatTemp: (tempC: number | null | undefined, fallback?: string) => string;
}

export const DISPLAY_PREFERENCES_STORAGE_KEY = 'vayusaathi-display-prefs.v1';

const DEFAULT_PREFERENCES: DisplayPreferences = {
  gpsAutoRefresh: true,
  tempUnit: 'C',
  airScale: 'naqi',
};

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

function loadStoredPreferences(): DisplayPreferences {
  if (typeof window === 'undefined') {
    return DEFAULT_PREFERENCES;
  }
  try {
    const raw = window.localStorage.getItem(DISPLAY_PREFERENCES_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_PREFERENCES;
    }
    const parsed = JSON.parse(raw) as Partial<DisplayPreferences>;
    return {
      gpsAutoRefresh:
        typeof parsed.gpsAutoRefresh === 'boolean'
          ? parsed.gpsAutoRefresh
          : DEFAULT_PREFERENCES.gpsAutoRefresh,
      tempUnit: parsed.tempUnit === 'F' ? 'F' : 'C',
      airScale: parsed.airScale === 'pm25' ? 'pm25' : 'naqi',
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function formatTemperature(
  tempC: number | null | undefined,
  unit: TemperatureUnit,
  fallback = '—',
): string {
  if (tempC == null || Number.isNaN(tempC)) {
    return fallback;
  }
  if (unit === 'F') {
    const tempF = (tempC * 9) / 5 + 32;
    return `${Math.round(tempF)}°F`;
  }
  return `${Math.round(tempC)}°C`;
}

/**
 * Provides persistent display and geolocation refresh preferences across views.
 */
export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<DisplayPreferences>(loadStoredPreferences);

  useEffect(() => {
    try {
      window.localStorage.setItem(DISPLAY_PREFERENCES_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage quota errors in restricted browsing contexts.
    }
  }, [prefs]);

  const setGpsAutoRefresh = useCallback((gpsAutoRefresh: boolean) => {
    setPrefs((prev) => ({ ...prev, gpsAutoRefresh }));
  }, []);

  const setTempUnit = useCallback((tempUnit: TemperatureUnit) => {
    setPrefs((prev) => ({ ...prev, tempUnit }));
  }, []);

  const setAirScale = useCallback((airScale: PrimaryAirScale) => {
    setPrefs((prev) => ({ ...prev, airScale }));
  }, []);

  const resetDisplayPreferences = useCallback(() => {
    setPrefs(DEFAULT_PREFERENCES);
    try {
      window.localStorage.removeItem(DISPLAY_PREFERENCES_STORAGE_KEY);
    } catch {
      // Ignore storage removal errors.
    }
  }, []);

  const formatTemp = useCallback(
    (tempC: number | null | undefined, fallback = '—') =>
      formatTemperature(tempC, prefs.tempUnit, fallback),
    [prefs.tempUnit],
  );

  const value = useMemo<PreferencesContextValue>(
    () => ({
      ...prefs,
      setGpsAutoRefresh,
      setTempUnit,
      setAirScale,
      resetDisplayPreferences,
      formatTemp,
    }),
    [
      prefs,
      setGpsAutoRefresh,
      setTempUnit,
      setAirScale,
      resetDisplayPreferences,
      formatTemp,
    ],
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

/**
 * Reads user display and live-GPS preferences; safe fallback if outside provider.
 */
export function useDisplayPreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    return {
      ...DEFAULT_PREFERENCES,
      setGpsAutoRefresh: () => undefined,
      setTempUnit: () => undefined,
      setAirScale: () => undefined,
      resetDisplayPreferences: () => undefined,
      formatTemp: (tempC, fallback = '—') =>
        formatTemperature(tempC, DEFAULT_PREFERENCES.tempUnit, fallback),
    };
  }
  return ctx;
}
