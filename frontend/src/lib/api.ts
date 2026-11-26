import type {
  AccountResponse,
  AuthConfigResponse,
  CheckInRequest,
  ConditionsResponse,
  MemoryResponse,
  PlanRequest,
  PlanResponse,
  SyncedProfile,
} from '../types/conditions';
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

async function extractErrorMessage(
  response: Response,
  fallbackMessage: string,
): Promise<string> {
  if (response.status === 429) {
    return 'Too many requests — please wait a moment before refreshing your plan.';
  }
  try {
    const body: unknown = await response.json();
    if (isApiErrorEnvelope(body)) {
      return body.error.message;
    }
  } catch {
    // Keep fallback message when response body is not JSON.
  }
  return `${fallbackMessage} (HTTP ${response.status}).`;
}

/**
 * Fetches the current backend service health status from `/api/v1/health`.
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
    throw new Error(
      await extractErrorMessage(response, 'Health check failed'),
    );
  }

  const data: unknown = await response.json();
  return data as HealthStatus;
}

/**
 * Fetches live or fallback air quality, weather, and safety conditions for a city.
 */
export async function fetchConditions(
  city: string,
  signal?: AbortSignal,
): Promise<ConditionsResponse> {
  const params = new URLSearchParams({ city: city.trim() });
  const response = await fetch(`/api/v1/conditions?${params.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Could not load air quality data'),
    );
  }

  const data: unknown = await response.json();
  return data as ConditionsResponse;
}

/**
 * Generates a Gemini-grounded or deterministic-fallback daily safety plan.
 */
export async function generatePlan(
  payload: PlanRequest,
  signal?: AbortSignal,
): Promise<PlanResponse> {
  const response = await fetch('/api/v1/plan', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Could not generate safety routine'),
    );
  }

  const data: unknown = await response.json();
  return data as PlanResponse;
}

/**
 * Fetches synced user profile and 7-day exposure summary.
 */
export async function fetchMemory(
  userId: string,
  signal?: AbortSignal,
): Promise<MemoryResponse> {
  const response = await fetch(`/api/v1/memory/${encodeURIComponent(userId)}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Could not load 7-day memory'),
    );
  }

  const data: unknown = await response.json();
  return data as MemoryResponse;
}

/**
 * Syncs the local user profile to the backend memory store.
 */
export async function syncProfileToMemory(
  userId: string,
  profile: SyncedProfile,
): Promise<MemoryResponse> {
  const response = await fetch(
    `/api/v1/memory/${encodeURIComponent(userId)}/profile`,
    {
      method: 'PUT',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(profile),
    },
  );

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Could not sync profile'),
    );
  }

  const data: unknown = await response.json();
  return data as MemoryResponse;
}

/**
 * Logs or updates today's exposure and symptom check-in.
 */
export async function logDailyCheckIn(
  userId: string,
  checkin: CheckInRequest,
): Promise<MemoryResponse> {
  const response = await fetch(
    `/api/v1/memory/${encodeURIComponent(userId)}/checkin`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(checkin),
    },
  );

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Could not log daily check-in'),
    );
  }

  const data: unknown = await response.json();
  return data as MemoryResponse;
}

/**
 * Fetches public Firebase Web SDK configuration from `/api/v1/auth/config`.
 */
export async function fetchAuthConfig(
  signal?: AbortSignal,
): Promise<AuthConfigResponse> {
  const response = await fetch('/api/v1/auth/config', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Could not load auth configuration'),
    );
  }

  const data: unknown = await response.json();
  return data as AuthConfigResponse;
}

/**
 * Migrates guest setup and 7-day check-ins into the signed-in Google account.
 */
export async function migrateGuestToAccount(
  idToken: string,
  guestId: string,
): Promise<AccountResponse> {
  const response = await fetch('/api/v1/account/migrate-guest', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ guest_id: guestId }),
  });

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Could not migrate guest data'),
    );
  }

  const data: unknown = await response.json();
  return data as AccountResponse;
}
