/**
 * High-accuracy browser geolocation helper with a brief settle window so coarse
 * IP/ISP pings do not overwrite tighter GPS/Wi-Fi fixes.
 */

export interface AccuratePositionOptions {
  /** Maximum time to wait for a tighter fix once the first fix arrives (ms). */
  settleMs?: number;
  /** Resolve immediately once accuracy is at or below this threshold (meters). */
  desiredAccuracyMeters?: number;
  /** Overall geolocation timeout (ms). */
  timeoutMs?: number;
}

export const COARSE_GPS_ACCURACY_METERS = 3000;
export const CONFIRMED_LOCATION_STORAGE_KEY = 'vayusaathi-confirmed-location';

export interface ConfirmedLocation {
  city: string;
  lat: number;
  lon: number;
  label: string;
  savedAt: number;
}

/**
 * Persists a user-confirmed city (from Search, Places, or Onboarding) so coarse
 * desktop IP/ISP geolocation never silently overrides it.
 */
export function saveConfirmedLocation(
  location: Omit<ConfirmedLocation, 'savedAt'>,
): void {
  try {
    const payload: ConfirmedLocation = {
      ...location,
      savedAt: Date.now(),
    };
    window.localStorage.setItem(
      CONFIRMED_LOCATION_STORAGE_KEY,
      JSON.stringify(payload),
    );
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

/**
 * Loads the most recent user-confirmed city from localStorage, if present.
 */
export function loadConfirmedLocation(): ConfirmedLocation | null {
  try {
    const raw = window.localStorage.getItem(CONFIRMED_LOCATION_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<ConfirmedLocation>;
    if (
      typeof parsed.city === 'string' &&
      parsed.city.trim() !== '' &&
      typeof parsed.lat === 'number' &&
      typeof parsed.lon === 'number' &&
      typeof parsed.label === 'string'
    ) {
      return {
        city: parsed.city,
        lat: parsed.lat,
        lon: parsed.lon,
        label: parsed.label,
        savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Acquires the tightest available `GeolocationCoordinates` within `settleMs`.
 */
export function getAccuratePosition(
  options: AccuratePositionOptions = {},
): Promise<GeolocationCoordinates> {
  const settleMs = options.settleMs ?? 3500;
  const desiredAccuracyMeters = options.desiredAccuracyMeters ?? 500;
  const timeoutMs = options.timeoutMs ?? 10_000;

  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Geolocation is not supported in this browser.'));
      return;
    }

    let settled = false;
    let bestCoords: GeolocationCoordinates | null = null;
    let watchId: number | null = null;
    let settleTimer: number | null = null;
    let overallTimer: number | null = null;

    const cleanup = (): void => {
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
        settleTimer = null;
      }
      if (overallTimer !== null) {
        window.clearTimeout(overallTimer);
        overallTimer = null;
      }
    };

    const finishSuccess = (coords: GeolocationCoordinates): void => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve(coords);
    };

    const finishError = (err: GeolocationPositionError | Error): void => {
      if (settled) {
        return;
      }
      if (bestCoords !== null) {
        finishSuccess(bestCoords);
        return;
      }
      settled = true;
      cleanup();
      reject(err);
    };

    overallTimer = window.setTimeout(() => {
      if (bestCoords !== null) {
        finishSuccess(bestCoords);
      } else {
        finishError(new Error('Location request timed out.'));
      }
    }, timeoutMs);

    watchId = navigator.geolocation.watchPosition(
      (position) => {
        const coords = position.coords;
        if (bestCoords === null || coords.accuracy < bestCoords.accuracy) {
          bestCoords = coords;
        }
        if (coords.accuracy <= desiredAccuracyMeters) {
          finishSuccess(bestCoords);
          return;
        }
        if (settleTimer === null) {
          settleTimer = window.setTimeout(() => {
            if (bestCoords !== null) {
              finishSuccess(bestCoords);
            }
          }, settleMs);
        }
      },
      (geoErr) => {
        finishError(geoErr);
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: timeoutMs,
      },
    );

    // Probe getCurrentPosition in parallel so permission denials (code 1)
    // fail fast without waiting for the full settle/timeout window.
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const coords = position.coords;
        if (bestCoords === null || coords.accuracy < bestCoords.accuracy) {
          bestCoords = coords;
        }
        if (coords.accuracy <= desiredAccuracyMeters) {
          finishSuccess(bestCoords);
        }
      },
      (geoErr) => {
        if (geoErr.code === 1) {
          finishError(geoErr);
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: timeoutMs,
      },
    );
  });
}
