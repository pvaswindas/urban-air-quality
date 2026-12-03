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
