import type { ApiErrorEnvelope, HealthStatus } from '../types/health';

function isApiErrorEnvelope(value: unknown): value is ApiErrorEnvelope {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  if (typeof record['error'] !== 'object' || record['error'] === null) {
    return false;
  }
  const errorObj = record['error'] as Record<string, unknown>;
  return (
    typeof errorObj['code'] === 'string' &&
    typeof errorObj['message'] === 'string'
  );
}

/**
 * Fetches the current backend service health status from `/api/v1/health`.
 *
 * @param signal Optional AbortSignal to cancel the in-flight request.
 * @returns The parsed HealthStatus response from the API.
 * @throws Error if the network request fails or returns a non-OK status.
 */
export async function fetchHealthStatus(
  signal?: AbortSignal,
): Promise<HealthStatus> {
  const response = await fetch('/api/v1/health', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    let message = `Health check failed with status ${response.status}.`;
    try {
      const body: unknown = await response.json();
      if (isApiErrorEnvelope(body)) {
        message = body.error.message;
      }
    } catch {
      // Keep the default HTTP status message if response body is not JSON.
    }
    throw new Error(message);
  }

  const data: unknown = await response.json();
  return data as HealthStatus;
}
