# Architecture and prompt flow

VayuSaathi runs as a single Cloud Run container (`asia-south1`) where FastAPI serves the REST API (`/api/v1/*`), readiness metadata (`/health`), and the compiled React single-page application (`frontend/dist`) from one origin.

## High-level system architecture

```mermaid
flowchart LR
  SPA["React 18 + TypeScript SPA (LandingView, 4-View Shell, ErrorBoundary)"] -->|"/api/v1/* + Auth Headers"| API["FastAPI on Cloud Run (Middleware, Rate Limiter, Routers)"]
  API --> ING["Conditions Service: OpenAQ v3, Open-Meteo 48h, Nominatim"]
  API --> RULES["Deterministic Engine: CPCB NAQI, Waking-Hour Windows, CO & Household Rules"]
  API --> AI["Gemini Flash Service (Primary -> Fallback -> Deterministic Fallback)"]
  API --> STORE["MemoryStore: Firestore Native (asia-south1) or InMemoryStore"]
```

### Runtime layers

- **Frontend (`frontend/src/`):** React 18 and strict TypeScript built with Vite and Tailwind CSS v3. Starts new visitors on [`LandingView.tsx`](../frontend/src/views/LandingView.tsx), transitions into 3-step [`WelcomeFlow.tsx`](../frontend/src/components/WelcomeFlow.tsx) or immediate Guest Mode (`Try live without setup`), and navigates across **Today**, **Day Plan**, **Places**, **My Setup / Household**, **Privacy**, **Terms**, and **Contact**, wrapped in [`ErrorBoundary.tsx`](../frontend/src/components/ErrorBoundary.tsx) with a 404 fallback in [`NotFoundView.tsx`](../frontend/src/views/NotFoundView.tsx).
- **Routers (`backend/app/routers/`):** Thin HTTP boundary validating payloads via Pydantic v2 and delegating to services:
  - [`health.py`](../backend/app/routers/health.py): `GET /health` (mounted in [`main.py`](../backend/app/main.py) via `get_healthz`) and `GET /api/v1/health`.
  - [`conditions.py`](../backend/app/routers/conditions.py): `GET /api/v1/conditions`.
  - [`plan.py`](../backend/app/routers/plan.py): `POST /api/v1/plan`.
  - [`verdict.py`](../backend/app/routers/verdict.py): `POST /api/v1/verdict`.
  - [`assistant.py`](../backend/app/routers/assistant.py): `POST /api/v1/assistant/chat`.
  - [`location.py`](../backend/app/routers/location.py): `GET /api/v1/locations/search` and `GET /api/v1/locations/reverse`.
  - [`account.py`](../backend/app/routers/account.py): `GET /api/v1/auth/config`, `/api/v1/account/me`, `/api/v1/account/setup`, `/api/v1/account/migrate-guest`, `/api/v1/account/places`, `/api/v1/account/timeline`, and `/api/v1/account/saved-plans`.
  - [`memory.py`](../backend/app/routers/memory.py): `GET /api/v1/memory/{user_id}`, `PUT /api/v1/memory/{user_id}/profile`, and `POST /api/v1/memory/{user_id}/checkin`.

## Data ingestion and resilience

[`build_conditions`](../backend/app/services/conditions_service.py) orchestrates location resolution, pollutant ingestion, weather retrieval, NAQI computation, and deterministic safety evaluation:

1. **Coordinate and city resolution:** City queries pass through `resolve_city` ([`weather_client.py`](../backend/app/services/weather_client.py)) using built-in Indian cities or population-ranked Open-Meteo geocoding ([`location.py`](../backend/app/services/location.py)). Coordinate queries check `find_nearest_builtin_city` first (matching nearby Indian cities within 25 km, such as `(11.22, 75.80)` to `Kozhikode`) before using client-supplied `location_label` or `saved_places` in [`planner.py`](../backend/app/services/planner.py).
2. **TTL and stale caches:**
   - [`air_client.py`](../backend/app/services/air_client.py): OpenAQ v3 (`/v3/locations` within 25 km radius) for live station telemetry paired with Open-Meteo Air Quality (`forecast_hours=48`), cached per `0.01`-degree cell in `_air_cache` (`TTLCache`, maxsize 128, 900s TTL) and `_stale_cache` (`LRUCache`, maxsize 256). Always tags Open-Meteo data as `"open_meteo_air_quality (modelled_estimate)"` and marks `is_fallback=True` when OpenAQ v3 has no active match.
   - [`weather_client.py`](../backend/app/services/weather_client.py): Open-Meteo weather snapshot and 48-hour temperature forecast with identical 15-minute `TTLCache` and 256-entry `LRUCache` stale fallback.
   - [`location.py`](../backend/app/services/location.py): Forward search (`TTLCache`, 1h TTL) and Nominatim reverse geocoding (`TTLCache`, 24h TTL) with clean `"Current Location"` degradation on transport errors.
3. **Bounded async HTTP retries:** [`http_retry.py`](../backend/app/services/http_retry.py) implements `read_bounded_json` with a hard `MAX_RESPONSE_BYTES` cap of 1 MiB (`1_048_576` bytes) and `get_json_with_retry` retrying transient timeouts, connection errors, and HTTP 5xx responses up to 2 times (`0.3s`, `0.8s` backoff). Upstream failures map cleanly to HTTP 502 with consumer-safe copy and never leak upstream provider names or stack traces.

## Deterministic safety and scheduling layer

All medical-threshold rules and time-window calculations run deterministically in Python before any LLM is invoked:

1. **Indian CPCB NAQI calculation ([`naqi.py`](../backend/app/services/naqi.py)):** Computes piecewise linear sub-indices across 6 CPCB bands (`Good` 0 to 50, `Satisfactory` 51 to 100, `Moderately Polluted` 101 to 200, `Poor` 201 to 300, `Very Poor` 301 to 400, `Severe` 401 to 500) for `pm2_5`, `pm10`, `no2`, `so2`, `co_mg_m3`, and `o3`, plus `who_pm25_multiple` against the WHO 2021 24-hour guideline (`15.0` ug/m3).
2. **Human waking-hour window selection ([`rules.py`](../backend/app/services/rules.py)):** `compute_hourly_windows` filters 24-hour forecasts by local hour so nighttime minima (such as `2:00 AM - 3:00 AM`) and midnight peaks (`12:00 AM - 1:00 AM`) never surface as daily recommendations:
   - `best_outdoor_window`: cleanest 2-hour window within `05:00` to `21:00`.
   - `morning_window`: cleanest 2-hour window within `05:00` to `10:00`.
   - `afternoon_evening_window`: cleanest 2-hour window within `15:00` to `20:30`.
   - `ventilation_window_slot`: cleanest daytime window within `06:00` to `20:00` (preferring midday `11:00` to `16:00` when `<= 90.0` ug/m3 PM2.5), otherwise `keep_sealed_use_hepa`.
   - `worst_smog_window` and tomorrow peak (`compute_tomorrow_outlook`): evaluated within `05:00` to `22:00`.
3. **Cold-wave, CO, household, pet, and appliance rules ([`rules.py`](../backend/app/services/rules.py)):**
   - `evaluate_safety_flags`: triggers `moderate_cold` (`feels_like_c <= 10.0`), `severe_cold` (`feels_like_c <= 4.0`), `co_heating_warning` (`temp_c <= 15.0`), non-cloth N95 mask tiers, and Indian emergency helplines (`112`, `108`, AIIMS `1800-116-117`).
   - `apply_setup_safety_overrides`: enforces CO warnings whenever `angithi_charcoal` or `wood_stove` is in `home_gear.heating_cooking` regardless of ambient temperature, plus helmet/open auto-rickshaw N95 warnings when `naqi > 200`.
   - `evaluate_household_alerts` and `build_proactive_insights`: score risk per household member (escalating infants, seniors, parents in `kids_and_parents`, asthma/COPD/heart/pregnancy conditions, sensitive eyes) and generate gear, pet (`dog`, `cat`, `bird`, `other`), venue, and opt-in transit insights.
4. **Zero-LLM Quick Verdicts ([`verdict.py`](../backend/app/services/verdict.py)):** `evaluate_quick_verdict` returns instant `go` / `modify` / `skip` answers for 5 everyday decisions (`go_for_run`, `open_windows`, `two_wheeler_commute`, `kids_outdoor_play`, `evening_walk`) grounded in `UserSetup` and waking-hour windows.

## Prompt flow and guardrails

### 1. Daily planner (`POST /api/v1/plan` and [`planner.py`](../backend/app/services/planner.py))

1. **Routine ownership and prompt assembly:** `_collect_user_routines` gathers user-owned schedules from `PlanRequest.custom_routines`, `UserSetup.lifestyle.activities`, and `UserSetup.members[*].routines` filtered by active `weekday` / `weekend` day type. `_build_prompt` serializes resolved `location_label`, `USER_PROFILE`, `USER_ROUTINES`, compact `USER_SETUP`, `SEVEN_DAY_MEMORY`, and `CONDITIONS_JSON`.
2. **Model chain and fallback:** `_build_candidate_models` attempts `settings.gemini_primary_model` then `settings.gemini_fallback_model` via `google-genai` structured JSON output (`GeminiPlanDraft`, 15s timeout, `temperature=0.2`, `max_output_tokens=1024`). If keys are unset or both models fail, `build_deterministic_fallback_plan` returns a complete rule-grounded `PlanResponse` (`model_used="deterministic-fallback"`).
3. **Empathetic guidance and post-guardrails:** Both Gemini `_SYSTEM_INSTRUCTION` and `_build_user_routine_block` evaluate the user's chosen time window using forecast PM2.5 metrics:
   - `<= 100` (Good/Satisfactory): confirms the slot and suggests comfortable habits.
   - `101 to 300` (Moderately Polluted/Poor): explains risk at the user's chosen time, provides `"If you still go"` precautions (N95/FFP2, quieter lanes, shorter duration), and offers an optional cleaner waking-hour alternative with why it helps and its health impact.
   - `> 300` (Very Poor/Severe): advises avoiding or postponing if possible, includes an `"If you must step out"` protection plan, and suggests a cleaner waking slot if available.
   - `_apply_safety_guardrails` scrubs accidental ISO-8601 timestamps into 12-hour times, prevents cloth-mask or unmasked outdoor advice when `mask_tier` requires an N95 (`contains_unsafe_mask_advice`), injects canonical CO warnings and emergency numbers, appends 7-day respiratory recovery reminders when triggered, and strips raw coordinates from summaries.

### 2. Conversational assistant (`POST /api/v1/assistant/chat` and [`assistant.py`](../backend/app/services/assistant.py))

1. **Zero-token gatekeeper:** `_run_zero_token_gatekeeper` intercepts greetings (`_GREETING_RE`) and unrelated off-topic questions (`_OFF_TOPIC_RE` without `_CORE_DOMAIN_RE`) in deterministic Python without calling Gemini, while allowing everyday queries (`_DOMAIN_RE`, including walks, errands, shopping, groceries, school runs, commuting, pets, and household member/place names).
2. **Clock-time lookup and guardrails:** When Gemini succeeds (`_GeminiAssistantDraft`), `_apply_assistant_guardrails` enforces 12-hour times, mask safety invariants on both `reply` and `suggested_plan.action`, and CO safety rules. In fallback mode (`_build_deterministic_assistant_reply`), `_extract_queried_hhmm` evaluates any user-mentioned waking time (such as `"5:00 PM"`) against hourly forecast data with empathetic tiering and `05:00` to `21:00` alternatives.

## Security architecture

- **Authentication and IDOR prevention ([`auth.py`](../backend/app/core/auth.py), [`memory.py`](../backend/app/routers/memory.py), [`plan.py`](../backend/app/routers/plan.py)):**
  - `get_current_actor` verifies Firebase JWT tokens locally using `google.oauth2.id_token.verify_firebase_token` with `audience=project_id`, rejecting invalid headers, `guest_`-prefixed `sub` claims, or invalid storage keys with HTTP 401.
  - `/api/v1/memory/{user_id}` enforces caller ownership (`_resolve_authorized_storage_key`), returning HTTP 403 on cross-user access.
  - `POST /api/v1/plan` derives actor setup and memory strictly from `get_current_actor` headers, ignoring untrusted body `user_id` fields.
- **Guest Mode and migration hygiene ([`memory_store.py`](../backend/app/services/memory_store.py), [`account.py`](../backend/app/routers/account.py), [`auth.tsx`](../frontend/src/lib/auth.tsx)):**
  - Anonymous guest IDs must match `^[a-zA-Z0-9_-]{24,64}$` (`validate_guest_id`).
  - `POST /api/v1/account/migrate-guest` requires a verified Google Sign-In actor (`require_authenticated_actor`), merges setup, profile, check-ins, and saved plans, then permanently deletes source guest records/collections in `migrate_guest_data` so a `guest_id` cannot be claimed repeatedly.
  - Client `guestId` rotates via `rotateUserId()` after successful migration and on sign-out.
- **Middleware, rate limiting, and headers ([`middleware.py`](../backend/app/core/middleware.py), [`rate_limit.py`](../backend/app/core/rate_limit.py)):**
  - `extract_client_ip` parses the rightmost valid IP from `X-Forwarded-For` to prevent client header spoofing behind Cloud Run's proxy.
  - `SlidingWindowRateLimiter` limits `/api/v1/plan` and `/api/v1/assistant/chat` to 15 requests/min (`RATE_LIMIT_PLAN_PER_MIN`), and `/api/v1/conditions`, `/api/v1/verdict`, `/api/v1/auth/config`, `/api/v1/memory/*`, `/api/v1/account/*`, and `/api/v1/locations/*` to 60 requests/min (`RATE_LIMIT_DEFAULT_PER_MIN`).
  - Every response sets `X-Request-ID`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Strict-Transport-Security`, and Firebase-compatible `Content-Security-Policy`; `/api/v1/account/*` and `/api/v1/memory/*` additionally set `Cache-Control: no-store`.
