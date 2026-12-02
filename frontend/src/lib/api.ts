import type {
  AccountResponse,
  AssistantChatRequest,
  AssistantChatResponse,
  AuthConfigResponse,
  CheckInRequest,
  ConditionsResponse,
  LocationCandidate,
  MapStationsResponse,
  MemoryResponse,
  PlanRequest,
  PlanResponse,
  ReverseLocationResponse,
  SavedAssistantPlan,
  SavedPlace,
  SavedPlaceInput,
  SyncedProfile,
  TimelineResponse,
  UserSetup,
  VerdictRequest,
  VerdictResponse,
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
  authHeaders: Record<string, string> = {},
): Promise<PlanResponse> {
  const response = await fetch('/api/v1/plan', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...authHeaders,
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
  authHeaders: Record<string, string> = {},
): Promise<MemoryResponse> {
  const response = await fetch(`/api/v1/memory/${encodeURIComponent(userId)}`, {
    method: 'GET',
    headers: { Accept: 'application/json', ...authHeaders },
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
  authHeaders: Record<string, string> = {},
): Promise<MemoryResponse> {
  const response = await fetch(
    `/api/v1/memory/${encodeURIComponent(userId)}/profile`,
    {
      method: 'PUT',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...authHeaders,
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
  authHeaders: Record<string, string> = {},
): Promise<MemoryResponse> {
  const response = await fetch(
    `/api/v1/memory/${encodeURIComponent(userId)}/checkin`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...authHeaders,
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

/**
 * Searches forward location candidates via `/api/v1/locations/search`.
 */
export async function searchLocations(
  query: string,
  limit = 5,
  signal?: AbortSignal,
): Promise<LocationCandidate[]> {
  const params = new URLSearchParams({ q: query.trim(), limit: String(limit) });
  const response = await fetch(`/api/v1/locations/search?${params.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Could not search places'),
    );
  }

  const data: unknown = await response.json();
  return data as LocationCandidate[];
}

/**
 * Reverse geocodes GPS coordinates via `/api/v1/locations/reverse`.
 */
export async function reverseGeocode(
  lat: number,
  lon: number,
  signal?: AbortSignal,
): Promise<ReverseLocationResponse> {
  const params = new URLSearchParams({
    lat: String(lat),
    lon: String(lon),
  });
  const response = await fetch(`/api/v1/locations/reverse?${params.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Could not resolve coordinates'),
    );
  }

  const data: unknown = await response.json();
  return data as ReverseLocationResponse;
}

/**
 * Fetches saved places for the current authenticated user or guest.
 */
export async function fetchSavedPlaces(
  authHeaders: Record<string, string>,
  signal?: AbortSignal,
): Promise<SavedPlace[]> {
  const response = await fetch('/api/v1/account/places', {
    method: 'GET',
    headers: { Accept: 'application/json', ...authHeaders },
    signal,
  });

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Could not load saved places'),
    );
  }

  const data: unknown = await response.json();
  return data as SavedPlace[];
}

/**
 * Creates a new saved place and returns the updated list.
 */
export async function createSavedPlace(
  authHeaders: Record<string, string>,
  place: SavedPlaceInput,
): Promise<SavedPlace[]> {
  const response = await fetch('/api/v1/account/places', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify(place),
  });

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Could not save place'),
    );
  }

  const data: unknown = await response.json();
  return data as SavedPlace[];
}

/**
 * Updates an existing saved place by ID and returns the updated list.
 */
export async function updateSavedPlace(
  authHeaders: Record<string, string>,
  placeId: string,
  place: SavedPlaceInput,
): Promise<SavedPlace[]> {
  const response = await fetch(
    `/api/v1/account/places/${encodeURIComponent(placeId)}`,
    {
      method: 'PUT',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify(place),
    },
  );

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Could not update place'),
    );
  }

  const data: unknown = await response.json();
  return data as SavedPlace[];
}

/**
 * Deletes a saved place by ID and returns the updated list.
 */
export async function deleteSavedPlace(
  authHeaders: Record<string, string>,
  placeId: string,
): Promise<SavedPlace[]> {
  const response = await fetch(
    `/api/v1/account/places/${encodeURIComponent(placeId)}`,
    {
      method: 'DELETE',
      headers: { Accept: 'application/json', ...authHeaders },
    },
  );

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Could not delete place'),
    );
  }

  const data: unknown = await response.json();
  return data as SavedPlace[];
}

/**
 * Fetches rich V1 UserSetup and 7-day summary from `/api/v1/account/me`.
 */
export async function fetchAccountMe(
  authHeaders: Record<string, string>,
  signal?: AbortSignal,
): Promise<AccountResponse> {
  const response = await fetch('/api/v1/account/me', {
    method: 'GET',
    headers: { Accept: 'application/json', ...authHeaders },
    signal,
  });

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Could not load your setup'),
    );
  }

  const data: unknown = await response.json();
  return data as AccountResponse;
}

/**
 * Saves rich V1 UserSetup via `PUT /api/v1/account/setup`.
 */
export async function saveAccountSetup(
  authHeaders: Record<string, string>,
  setup: UserSetup,
): Promise<AccountResponse> {
  const response = await fetch('/api/v1/account/setup', {
    method: 'PUT',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify(setup),
  });

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Could not save your setup'),
    );
  }

  const data: unknown = await response.json();
  return data as AccountResponse;
}

/**
 * Evaluates a 1-tap deterministic activity verdict via `POST /api/v1/verdict`.
 */
export async function fetchQuickVerdict(
  payload: VerdictRequest,
  authHeaders: Record<string, string>,
  signal?: AbortSignal,
): Promise<VerdictResponse> {
  const response = await fetch('/api/v1/verdict', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Could not evaluate activity'),
    );
  }

  const data: unknown = await response.json();
  return data as VerdictResponse;
}

/**
 * Fetches multi-place day timeline and travel comparison from `/api/v1/account/timeline`.
 */
export async function fetchPlaceTimeline(
  authHeaders: Record<string, string>,
  options: {
    currentLat?: number;
    currentLon?: number;
    currentNaqi?: number;
  } = {},
  signal?: AbortSignal,
): Promise<TimelineResponse> {
  const params = new URLSearchParams();
  if (options.currentLat !== undefined && options.currentLon !== undefined) {
    params.set('current_lat', String(options.currentLat));
    params.set('current_lon', String(options.currentLon));
  }
  if (options.currentNaqi !== undefined) {
    params.set('current_naqi', String(options.currentNaqi));
  }
  const query = params.toString();
  const url = query
    ? `/api/v1/account/timeline?${query}`
    : '/api/v1/account/timeline';
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json', ...authHeaders },
    signal,
  });

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Could not load place timeline'),
    );
  }

  const data: unknown = await response.json();
  return data as TimelineResponse;
}

/**
 * Sends a conversational plan question to `/api/v1/assistant/chat`.
 */
export async function sendAssistantChat(
  payload: AssistantChatRequest,
  authHeaders: Record<string, string>,
  signal?: AbortSignal,
): Promise<AssistantChatResponse> {
  const response = await fetch('/api/v1/assistant/chat', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Could not reach VayuSaathi assistant'),
    );
  }

  const data: unknown = await response.json();
  return data as AssistantChatResponse;
}

/**
 * Fetches saved assistant plan adjustments from `/api/v1/account/saved-plans`.
 */
export async function fetchSavedAssistantPlans(
  authHeaders: Record<string, string>,
  signal?: AbortSignal,
): Promise<SavedAssistantPlan[]> {
  const response = await fetch('/api/v1/account/saved-plans', {
    method: 'GET',
    headers: { Accept: 'application/json', ...authHeaders },
    signal,
  });

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Could not load saved plans'),
    );
  }

  const data: unknown = await response.json();
  return data as SavedAssistantPlan[];
}

/**
 * Persists a suggested plan card via POST `/api/v1/account/saved-plans`.
 */
export async function saveAssistantPlan(
  plan: SavedAssistantPlan,
  authHeaders: Record<string, string>,
): Promise<SavedAssistantPlan[]> {
  const response = await fetch('/api/v1/account/saved-plans', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify(plan),
  });

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Could not save plan adjustment'),
    );
  }

  const data: unknown = await response.json();
  return data as SavedAssistantPlan[];
}

/**
 * Deletes a saved assistant plan adjustment by ID.
 */
export async function deleteSavedAssistantPlan(
  planId: string,
  authHeaders: Record<string, string>,
): Promise<SavedAssistantPlan[]> {
  const response = await fetch(
    `/api/v1/account/saved-plans/${encodeURIComponent(planId)}`,
    {
      method: 'DELETE',
      headers: { Accept: 'application/json', ...authHeaders },
    },
  );

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Could not remove saved plan'),
    );
  }

  const data: unknown = await response.json();
  return data as SavedAssistantPlan[];
}

/**
 * Fetches grid-cached ground monitoring stations within the viewport bounds
 * from `GET /api/v1/map/stations`.
 */
export async function fetchMapStations(
  bounds: {
    minLat: number;
    minLon: number;
    maxLat: number;
    maxLon: number;
    centerLat?: number;
    centerLon?: number;
  },
  signal?: AbortSignal,
): Promise<MapStationsResponse> {
  const params = new URLSearchParams({
    min_lat: String(bounds.minLat),
    min_lon: String(bounds.minLon),
    max_lat: String(bounds.maxLat),
    max_lon: String(bounds.maxLon),
  });
  if (bounds.centerLat !== undefined && bounds.centerLon !== undefined) {
    params.set('center_lat', String(bounds.centerLat));
    params.set('center_lon', String(bounds.centerLon));
  }

  const response = await fetch(`/api/v1/map/stations?${params.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Could not load nearby map stations'),
    );
  }

  const data: unknown = await response.json();
  return data as MapStationsResponse;
}
