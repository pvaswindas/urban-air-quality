# VayuSaathi Project Log

## 2026-11-26 — Milestone 1: Deploy-first vertical slice

1. **Tools used:** FastAPI, Pydantic v2, `pydantic-settings`, Ruff, `mypy`, `pytest`, `httpx`, React 18, TypeScript, Vite, Tailwind CSS v3, Docker, and GitHub Actions.
2. **Why they were selected:** Matched the repository architecture and quality-gate rules (`GEMINI.md` and `.agents/rules/`) for a single-container Cloud Run deployment (`asia-south1`) with strict static analysis and ≥80% backend test coverage.
3. **Prompt & design notes:** Scoped strictly to the Milestone 1 vertical slice (`/api/v1/health`, JSON error envelope, SPA static serving, and mobile-first UI status check) before adding external APIs or GenAI logic.
4. **GenAI vs. human verification:** GenAI scaffolded the backend, frontend, multi-stage `Dockerfile`, and CI workflow; all lint, type, coverage, and build gates were executed and verified locally.

## 2026-11-26 — Build Step 3: Environmental ingestion, Indian NAQI, and safety rules

1. **Tools used:** `httpx` (async), `cachetools` (`TTLCache`), `respx`, Pydantic v2, Ruff, `mypy`, and `pytest`.
2. **Why they were selected:** Enabled non-blocking OpenAQ v3 + Open-Meteo ingestion with 15-minute coordinate-rounded caching, deterministic CPCB NAQI and cold/CO safety rules, and fully isolated `respx`-mocked tests.
3. **Prompt & design notes:** Kept `naqi.py` and `rules.py` pure and deterministic; added graceful OpenAQ-to-Open-Meteo fallback with explicit `"modelled_estimate"` provenance tagging and `is_fallback` flag.
4. **GenAI vs. human verification:** GenAI implemented the schemas, NAQI calculator, safety rule engine, API clients, `/api/v1/conditions` router, and 26 new unit/API tests; all Ruff, strict `mypy`, and `pytest` coverage checks (92.83%) passed locally.

## 2026-11-26 — Cloud Run CD workflow and Starlette 422 cleanup

1. **Tools used:** GitHub Actions (`workflow_run`, `workflow_dispatch`), `google-github-actions/auth@v3` (Workload Identity Federation), `google-github-actions/setup-gcloud@v3`, PyYAML, Ruff, `mypy`, and `pytest`.
2. **Why they were selected:** Separated deployment from CI so Cloud Run (`asia-south1`) deploys only after `CI` succeeds on `main` (or via manual dispatch) without hardcoding credentials or overwriting Cloud Run env/secret bindings.
3. **Prompt & design notes:** Replaced deprecated `HTTP_422_UNPROCESSABLE_ENTITY` with `HTTP_422_UNPROCESSABLE_CONTENT` in `backend/app/core/errors.py` to eliminate the Starlette deprecation warning.
4. **GenAI vs. human verification:** GenAI authored `.github/workflows/cd.yml` and updated `errors.py`; YAML syntax, Ruff, strict `mypy`, and all 29 `pytest` cases (92.83% coverage) passed locally.

## 2026-11-26 — Build Step 4: Gemini 2.5 Flash grounded planner and React dashboard

1. **Tools used:** `google-genai` (`gemini-2.5-flash` structured JSON output), Pydantic v2, React 18, TypeScript, Tailwind CSS v3, SVG chart, Ruff, `mypy`, and `pytest`.
2. **Why they were selected:** Structured Gemini output keeps responses schema-valid while post-generation guardrails and deterministic fallback guarantee safety invariants even when `GEMINI_API_KEY` is missing or rate-limited.
3. **Prompt & design notes:** Extracted `build_conditions` into `conditions_service.py` so `GET /api/v1/conditions` and `POST /api/v1/plan` share identical NAQI and safety logic; built the responsive React dashboard with relative `/api/v1/...` paths for Cloud Run.
4. **GenAI vs. human verification:** GenAI implemented `schemas/plan.py`, `services/planner.py`, `routers/plan.py`, `test_plan_api.py`, and the React dashboard components; all backend lint/type/coverage checks (33 passed, 92.45% coverage) and `npm run build` passed locally.

## 2026-11-26 — Build Step 5: Atmospheric 3D UI, User Profile, and Bento Dashboard

1. **Tools used:** React 18, TypeScript (strict), Tailwind CSS v3, HTML5 `<canvas>` 3D perspective projection, `localStorage`, and browser Geolocation API.
2. **Why they were selected:** Delivered an Apple Weather / IQAir-inspired atmospheric UI with zero heavy 3D bundle bloat (`three` avoided), single-call `POST /api/v1/plan` loading, and persistent client-side personalization.
3. **Prompt & design notes:** Added `AtmosphereCanvas.tsx` (NAQI/wind/cold-wave reactive particles with `prefers-reduced-motion`), 2-step skippable onboarding, slide-over `ProfileDrawer.tsx`, interactive 24h PM2.5 scrubbing chart, 3D flip Myth-Buster cards, and clickable Indian emergency helpline links.
4. **GenAI vs. human verification:** GenAI authored all frontend components and types; `tsc --noEmit && vite build` passed with zero TypeScript or bundler errors.

## 2026-11-26 — Build Step 6: Firestore 7-day exposure memory & daily check-in UI

1. **Tools used:** `google-cloud-firestore` (`AsyncClient`), `InMemoryStore` fallback, Pydantic v2, React 18, TypeScript, `crypto.randomUUID()`, Ruff, `mypy`, and `pytest`.
2. **Why they were selected:** Enabled anonymous UUID-keyed 7-day exposure and symptom memory with zero login friction, automatic in-memory fallback when `FIRESTORE_ENABLED=false`, and grounded routine adaptation.
3. **Prompt & design notes:** Added `MemoryStore` protocol (`FirestoreMemoryStore` + `InMemoryStore`), `/api/v1/memory/{user_id}` REST endpoints with regex `user_id` validation, `SEVEN_DAY_MEMORY` grounding in `planner.py`, and `ExposureMemoryCard.tsx` with 1-tap check-ins and a 7-day NAQI exposure strip.
4. **GenAI vs. human verification:** GenAI authored the memory schemas, store, router, planner memory grounding, `test_memory_api.py`, and frontend check-in UI; all backend checks (39 passed, 89.83% coverage) and `npm run build` passed locally.

## 2026-11-27 — Build Step 7: Production hardening, UI polish, and portfolio README

1. **Tools used:** Python `time.monotonic()` + `collections.deque` sliding-window rate limiter, FastAPI HTTP middleware, Google Cloud Logging JSON log formatting, SVG/Web Manifest PWA assets, Ruff, `mypy`, and `pytest`.
2. **Why they were selected:** Protected `POST /api/v1/plan` from quota abuse with zero external dependencies, enabled traceable Cloud Run logs via `X-Request-ID`, and improved shareability and mobile polish.
3. **Prompt & design notes:** Added `SlidingWindowRateLimiter` (15/min on `/api/v1/plan`, 60/min on `/api/v1/conditions` and `/api/v1/memory/*`), `GET /healthz`, security headers, clean symptom formatting, 1-click "Copy safety brief", friendly 429 cooldown handling, and a portfolio-ready root `README.md`. Note: `/healthz` was later moved to `/health` (`main.py`) to avoid Google Cloud Run's reserved health-check path behavior.
4. **GenAI vs. human verification:** GenAI implemented all hardening, UI polish, and documentation updates; backend checks and `npm run build` passed locally.

## 2026-11-27 — Build Step 8: Firebase Auth, Guest Mode migration, and rich UserSetup

1. **Tools used:** `firebase-admin` (backend ID token verification), `firebase` Web SDK (`signInWithPopup` + `GoogleAuthProvider`), Pydantic v2, React Context, Ruff, `mypy`, and `pytest`.
2. **Why they were selected:** Enabled zero-friction Guest Mode (`X-Guest-ID`) with seamless upgrade to Google Sign-In (`Authorization: Bearer <token>`) and automatic guest-to-account data migration, while keeping Firebase Web config runtime-served from `/api/v1/auth/config`.
3. **Prompt & design notes:** Added `HouseholdMember`, `HomeGearSetup`, `LifestyleSetup`, `SavedPlace`, and `UserSetup` schemas, `MemoryStore` setup & migration methods, `/api/v1/account/*` endpoints, and `AuthProvider` + Google Sign-In UI in `TopBar.tsx`.
4. **GenAI vs. human verification:** GenAI authored the auth dependency, account schemas/router, guest migration, `test_account_api.py`, and frontend `AuthProvider`; all backend checks and `npm run build` passed locally.

## 2026-11-27 — Build Step 9: Precision location engine, Saved Places CRUD, and shimmer UX

1. **Tools used:** Open-Meteo Geocoding API, OpenStreetMap Nominatim reverse geocoding, Haversine distance calculation, `cachetools.TTLCache`, React 18, TypeScript, Ruff, `mypy`, and `pytest`.
2. **Why they were selected:** Replaced coarse city-only lookups with exact coordinate-based Saved Places (`Home`, `Office`, `Gym`, `School`, `Cafe`, `Mall`, `Custom`), Live GPS reverse geocoding, non-destructive Explore Mode, and live sensor distance provenance.
3. **Prompt & design notes:** Added `/api/v1/locations/search`, `/api/v1/locations/reverse`, `/api/v1/account/places` CRUD, `sensor_distance_km` on `LocationInfo`, `PlacesModal.tsx` with debounced autocomplete + GPS pin capture, 12-hour human-readable time formatting, and full shimmer/progress loading states across location and language switches.
4. **GenAI vs. human verification:** GenAI authored the location/geocoding service, Saved Places CRUD, `test_location_api.py`, and frontend 3-mode location engine; all backend checks (52 passed, 89.80% coverage) and `npm run build` passed locally.

## 2026-11-27 — Playwright E2E suite & live local verification

1. **Tools used:** `@playwright/test` (`desktop-chromium` 1440×900 and `mobile-chromium` 390×844), Chromium, and local Uvicorn serving `frontend/dist`.
2. **Why they were selected:** Verified real end-to-end journeys (single-plan boot, Guest Mode, city & language switching, daily check-in & symptom formatting, Profile drawer, clipboard copy, and mobile responsiveness) against the real FastAPI + OpenAQ/Open-Meteo + Gemini stack.
3. **Prompt & design notes:** Caught and fixed a duplicate `"Call Call ..."` prefix on emergency helpline links in `RoutinePanel.tsx`, and added `E2E_PORT` support in `playwright.config.ts` so E2E runs cleanly with `RATE_LIMIT_ENABLED=false` even when port 8000 is occupied.
4. **GenAI vs. human verification:** GenAI authored `playwright.config.ts` and `e2e/vayusaathi.spec.ts`; all 12 desktop and mobile E2E tests passed in 1.0m with zero console, page, or 5xx errors.

## 2026-11-27 — Build Step 10: Household risk floor, My Setup UI, and cause-and-effect routines

1. **Tools used:** FastAPI, Pydantic v2, deterministic safety rules, Gemini structured output, React 18, TypeScript, Playwright, Ruff, `mypy`, and `pytest`.
2. **Why they were selected:** Synthesized household members, health sensitivities, home gear/custom items, and lifestyle schedules into deterministic per-member alerts and cause-and-effect routines without exposing developer jargon.
3. **Prompt & design notes:** Added `MemberAlert`, `why_it_matters`, `evaluate_household_alerts`, `apply_setup_safety_overrides`, `SetupModal.tsx` (3 tabs: Household, Home & Gear, Lifestyle), `HouseholdShield`, and removed `gemini-*` / `Firestore` / `Local Memory` badges from visible UI.
4. **GenAI vs. human verification:** GenAI authored the backend rules/planner upgrades, `test_household_plan.py`, `SetupModal.tsx`, and Step 10 E2E tests; all backend checks, `npm run build`, and Playwright desktop/mobile E2E tests passed locally.

## 2026-11-27 — Build Step 11: Mobile-first consumer UI/UX redesign & E2E verification

1. **Tools used:** React 18, TypeScript, Tailwind CSS v3, `Plus Jakarta Sans` typography, `tabular-nums`, `MobileNav` bottom tab bar, native-feeling mobile bottom sheets, and Playwright E2E.
2. **Why they were selected:** Eliminated dashboard clutter, added a thumb-friendly 4-tab mobile bottom bar (`Today`, `Places`, `Household`, `Profile`) with safe-area padding, converted modals to bottom sheets on `< sm`, and improved contrast behind the Hero.
3. **Prompt & design notes:** Replaced `.bento-tilt` with restrained `surface-card` surfaces (`bg-slate-900/70 backdrop-blur-xl border-white/[0.08]`), softened `AtmosphereCanvas` opacity, and added Test 11 verifying mobile bottom navigation and zero developer jargon.
4. **GenAI vs. human verification:** GenAI authored the visual polish, `MobileNav.tsx`, bottom-sheet modal layouts, and Step 11 E2E test; `npm run build` and all 22 Playwright E2E tests passed locally.

## 2026-11-27 — Build Step 12: Quick Verdicts, Multi-Place Day Timeline & Travel Detection

1. **Tools used:** FastAPI, Pydantic v2, `asyncio.gather`, React 18, TypeScript, Tailwind CSS, and Playwright E2E.
2. **Why they were selected:** Added zero-Gemini deterministic 1-tap activity verdicts (`POST /api/v1/verdict`), concurrent multi-place day evaluation (`GET /api/v1/account/timeline`) with >30 km travel comparison, and 12-hour ventilation guidance formatting (`rules.py`) so no raw ISO timestamps appear in consumer copy.
3. **Prompt & design notes:** Added `QuickVerdictCard.tsx` ("Should I do this now?"), `PlaceTimelineCard.tsx` ("Your day across places"), contextual travel banner in `App.tsx`, backend unit tests (`test_verdict_timeline.py`), and Playwright Test 12.
4. **GenAI vs. human verification:** GenAI authored the Step 12 backend endpoints, frontend cards, and tests; `ruff check`, `ruff format --check`, `mypy`, `pytest` (57 passed, 85.66% coverage), `npm run build`, and all 24 Playwright desktop/mobile E2E tests passed locally.

## 2026-11-27 — Build Step 13: Welcome & Adaptive Onboarding, Live Location Autocomplete & Zero-Default Boot

1. **Tools used:** FastAPI, Pydantic v2, React 18, TypeScript, Tailwind CSS v3, `@playwright/test` (`desktop-chromium` 1440×900 & `mobile-chromium` 390×844), Ruff, `mypy`, and `pytest`.
2. **Why they were selected:** Removed the hardcoded Delhi default so fresh visitors never trigger premature fetches, replaced the 2-step modal with a dedicated 3-step full-viewport Welcome & Adaptive Onboarding flow (`WelcomeFlow.tsx`), and unified location search across the app with a debounced `LocationAutocomplete.tsx` component backed by `/api/v1/locations/search`.
3. **Prompt & design notes:** Added backend query validation (`min_length=2`, default `limit=6`) and near-duplicate filtering in `location.py`; added keyboard-accessible `LocationAutocomplete` in `WelcomeFlow`, `TopBar`, and `PlacesModal`; fixed coordinate-based heading and check-in city resolution in `App.tsx` caught during the Playwright E2E fix loop; added Step 13 Playwright tests (Tests 13–15).
4. **GenAI vs. human verification:** GenAI authored the backend deduplication, `LocationAutocomplete`, `WelcomeFlow`, `App.tsx`/`TopBar.tsx`/`PlacesModal.tsx` integrations, and Playwright E2E tests; `ruff check`, `ruff format --check`, `mypy`, `pytest` (58 passed, 85.62% coverage), `npm run build`, and all 30 Playwright desktop/mobile E2E tests passed locally.

## 2026-11-27 — Build Step 14: 4-View Multi-Page Assistant Shell, Adaptive Solo/Household UI & Plain-English Metrics

1. **Tools used:** React 18, TypeScript, Tailwind CSS v3, `lucide-react`, URL hash routing, and `@playwright/test` (`desktop-chromium` 1440×900 & `mobile-chromium` 390×844).
2. **Why they were selected:** Replaced the single long scrolling dashboard with 4 focused views (`Today`, `Day Plan`, `Places`, `My Setup`/`Household`), eliminated emojis with crisp Lucide icons, dynamically adapted navigation and copy between solo and multi-member households, and translated pollutant/weather numbers into plain-English lived-experience impact.
3. **Prompt & design notes:** Added `plainMetrics.ts`, `DesktopNav.tsx`, `PlaceCategoryIcon.tsx`, `SavedPlacesManager.tsx`, and the 4 view modules (`TodayView.tsx`, `DayPlanView.tsx`, `PlacesView.tsx`, `HouseholdView.tsx`); fixed a view-unmount bug during background plan refreshes caught by Playwright Test 4; added Step 14 Playwright tests (Tests 16–18).
4. **GenAI vs. human verification:** GenAI authored the multi-view shell, plain-English metric translator, adaptive setup UI, and Playwright E2E updates; `npm run build` and all 36 Playwright desktop/mobile E2E tests passed locally in 2.0m with zero errors or retries.

## 2026-11-27 — Build Step 15: Per-Member Weekday/Weekend Routines, 48h Tomorrow Outlook, Trade-Offs & Proactive Insights

1. **Tools used:** FastAPI, Pydantic v2, Open-Meteo 48-hour air quality/weather forecasts, React 18, TypeScript, Tailwind CSS v3, Ruff, `mypy`, `pytest`, `respx`, and `@playwright/test`.
2. **Why they were selected:** Enabled realistic per-member commute modes and weekday/weekend routines, Today vs. Tomorrow comparison from 48-hour forecasts, practical trade-offs with direct-impact explanations, and non-preachy proactive gear/place/commute suggestions.
3. **Prompt & design notes:** Added `MemberRoutine`, `TomorrowOutlook`, `ProactiveInsight`, `compute_tomorrow_outlook`, `build_proactive_insights`, `day_type` grounding in `planner.py`, per-member routine editor in `HouseholdView.tsx`, Weekday/Weekend toggle + Today vs. Tomorrow + Smart Suggestions in `DayPlanView.tsx`, and trade-off/direct-impact callouts in `RoutinePanel.tsx`.
4. **GenAI vs. human verification:** GenAI authored the Step 15 backend schemas, rules, planner upgrades, unit tests (`test_step15_routines_outlook.py`), frontend views, and Playwright E2E tests (Tests 19–20); `ruff check`, `ruff format --check`, `mypy`, `pytest` (62 passed, 86.28% coverage), `npm run build`, and all 40 Playwright desktop/mobile E2E tests passed locally.

## 2026-11-27 — Build Step 16: Grounded Conversational Assistant & Persistable Day Plan Adjustments

1. **Tools used:** FastAPI, Pydantic v2, Google Gemini SDK (`google-genai`), Firestore / In-Memory Store, React 18, TypeScript, Tailwind CSS v3, `lucide-react`, Ruff, `mypy`, `pytest`, `respx`, and `@playwright/test`.
2. **Why they were selected:** Added a grounded conversational assistant (`POST /api/v1/assistant/chat`) backed by live air/weather conditions, 48-hour `tomorrow_outlook`, deterministic safety rules, and saved `UserSetup` context, plus user-scoped Saved Assistant Plans CRUD (`GET`/`POST`/`DELETE /api/v1/account/saved-plans`, max 12, preserved in guest-to-Google migration) so users can convert chat recommendations into persistent Day Plan items with 1 tap.
3. **Prompt & design notes:** Created `backend/app/schemas/assistant.py`, `backend/app/services/assistant.py`, `backend/app/routers/assistant.py`, `AssistantBar.tsx`, and `AssistantDrawer.tsx` (responsive desktop modal / mobile bottom sheet); integrated `"Saved from Assistant"` + `"Ask to adjust plan"` into `DayPlanView.tsx`; fixed word-boundary matching in `_apply_assistant_guardrails` (`\bmask\b` vs `"unmasked"`); added `test_assistant_chat.py` and Playwright Tests 21–22.
4. **GenAI vs. human verification:** GenAI authored the Step 16 backend endpoints/guardrails/persistence, frontend assistant UI, and tests; `ruff check`, `ruff format --check`, `mypy`, `pytest` (66 passed, 84.92% coverage), `npm run build`, and all 44 Playwright desktop/mobile E2E tests passed locally.

## 2026-11-27 — Build Step 17: Real-World Indian Living Setups, Pets, Appliances & Grounded Rules

1. **Tools used:** FastAPI, Pydantic v2, React 18, TypeScript, Tailwind CSS v3, `lucide-react`, Ruff, `mypy`, `pytest`, and `@playwright/test` (`desktop-chromium` 1440×900 & `mobile-chromium` 390×844).
2. **Why they were selected:** Expanded onboarding and setup to match real Indian households — adding joint families (`kids_and_parents`), `pets` (`dog`, `cat`, `bird`, `other`), `auto_rickshaw` commutes, `infant_toddler` roles, `sensitive_eyes`, evaporative coolers/split ACs/incense coils/cloth masks, and `park`/`college_daycare` places — and wired every option into deterministic rules, quick verdicts, and Gemini prompt grounding.
3. **Prompt & design notes:** Updated `backend/app/schemas/account.py`, `rules.py`, `verdict.py`, `planner.py`, and `assistant.py` cleanly without breaking existing stored profiles; upgraded `WelcomeFlow.tsx` Step 3 into a balanced 3×2 grid with an optional Pets strip; mirrored all new options across `HouseholdView.tsx`, `SetupModal.tsx`, `SavedPlacesManager.tsx`, `PlacesModal.tsx`, and `PlaceCategoryIcon.tsx`; added `test_step17_realworld_options.py` and Playwright Test 23.
4. **GenAI vs. human verification:** GenAI authored the schema extensions, deterministic pet/appliance/eye/commute rules, frontend UI updates, and tests; `ruff check`, `ruff format --check`, `mypy`, `pytest` (69 passed, 85.42% coverage), `npm run build`, and all 46 Playwright desktop/mobile E2E tests passed locally.

## 2026-11-29 — Build Step 18: Reliability, Zero-Token Gatekeeper, Relationship & Default Place Polish

1. **Tools used:** FastAPI, Pydantic v2, `httpx`, `cachetools` (`LRUCache` + `TTLCache`), React 18, TypeScript, Tailwind CSS v3, `lucide-react`, Ruff, `mypy`, `pytest`, `respx`, and `@playwright/test` (`desktop-chromium` 1440×900 & `mobile-chromium` 390×844).
2. **Why they were selected:** Hardened upstream weather/air resilience with async retry + stale-cache fallback and consumer-safe errors, eliminated unnecessary Gemini token spend on greetings/off-topic chat messages, improved Indian city geocoding accuracy by population ranking, and streamlined the UI to clean English with expanded household relationships and single-default saved place management.
3. **Prompt & design notes:** Added deterministic zero-token gatekeeper in `assistant.py`, population + exact-name geocoding ranking in `location.py` and `weather_client.py`, shared retry helper `http_retry.py` with `_stale_cache` in `weather_client.py` and `air_client.py`, expanded `RelationshipType` (`brother`, `sister`, `grandparent`, `relative`, `friend`, `colleague`, `caregiver`) and `SavedPlace.is_default` enforcement in `memory_store.py`, fixed `"with PM2.5 at"` grammar in `verdict.py`, formatted `dominant_pollutant` cleanly (`PM2.5`), removed the language switcher and Myth-Busters section, and added `test_step18_gatekeeper_reliability.py` plus Playwright Test 24.
4. **GenAI vs. human verification:** GenAI implemented all backend hardening, frontend UI cleanup, unit tests, and E2E verification; `ruff check`, `ruff format --check`, `mypy`, `pytest` (74 passed, 85.93% coverage), `npm run build`, and all 48 Playwright desktop/mobile E2E tests passed locally.

## 2026-11-29 — Build Step 19: Mobile Header Craft, Relationship Chip Picker, Travel Auto-Refresh & Carry Strip

1. **Tools used:** React 18, TypeScript (strict), Tailwind CSS v3, `lucide-react`, browser Geolocation API (`watchPosition` + `visibilitychange`), and `@playwright/test` (`desktop-chromium` 1440×900 & `mobile-chromium` 390×844).
2. **Why they were selected:** Reclaimed ~30% of mobile viewport height with a single-row 52px header and bottom-sheet Location Switcher, improved form ergonomics with a custom dark-mode `RelationshipPicker` chip grid, added zero-token deterministic `"Before you step out"` carry chips, and replaced harsh GPS permission errors with silent Default Place fallback and >2 km travel auto-refresh.
3. **Prompt & design notes:** Added `LocationSwitcherSheet.tsx`, `RelationshipPicker.tsx`, `frontend/src/lib/geo.ts` (`distanceKm`), and `buildCarryChecklist` in `plainMetrics.ts`; slimmed `AssistantBar.tsx` (removing `"Grounded"` and hardcoded `"Riya"`, displaying real member names and active explored city); fixed a mobile flexbox truncation collapse in `SavedPlacesManager.tsx` and duplicate `City, City` labels in `TopBar.tsx` caught during Playwright verification; added Playwright Test 25.
4. **GenAI vs. human verification:** GenAI implemented all Step 19 components, hooks, layout fixes, and E2E assertions; `npm run build` (`tsc --noEmit && vite build`) and all 50 Playwright desktop/mobile E2E tests passed locally in 3.8m.

## 2026-11-29 — Build Step 20: Security Hardening (IDOR Closure, Guardrails, CSP & Cloud Run Rate Limiting)

1. **Tools used:** FastAPI, Pydantic v2, `google.oauth2.id_token`, `cachetools`, React 18, TypeScript, `@playwright/test`, Ruff, `mypy`, and `pytest`.
2. **Why they were selected:** Closed confirmed static-audit findings across authentication, authorization, guest migration, outbound HTTP bounds, LLM guardrails, security headers, and rate limiting behind Cloud Run without breaking consumer workflows.
3. **Prompt & design notes:** Enforced ownership checks in `routers/memory.py` and ignored `payload.user_id` overrides on `POST /api/v1/plan`; required 24 to 64 character high-entropy `X-Guest-ID` keys (`validate_guest_id`), deleted source guest data after migration (`migrate_guest_data`), rejected `guest_`-prefixed Firebase UIDs, and rotated `guestId` on sign-out in `auth.tsx`. Hardened LLM boundary caps, gatekeeper bypasses, raw model/error scrubbing, rightmost `X-Forwarded-For` IP extraction (`extract_client_ip`), `/api/v1/auth/config` rate limiting, `Strict-Transport-Security`, `Cache-Control: no-store`, Firebase-compatible CSP (`middleware.py`), `read_bounded_json` 1 MiB response caps (`http_retry.py`), and helpline `tel:` extraction (`RoutinePanel.tsx`).
4. **GenAI vs. human verification:** A human-directed security audit identified the IDOR, migration, and header gaps; GenAI implemented all remediations and `test_step20_security_hardening.py`; Ruff, strict `mypy`, 82 `pytest` tests (86.01% coverage), `npm run build`, and all 50 Playwright E2E checks passed locally.

## 2026-11-30 — Build Step 21: Responsive Desktop Onboarding, Father/Mother Relationships & 768px Tablet Layout

1. **Tools used:** React 18, TypeScript, Tailwind CSS v3, FastAPI schemas, `pytest`, and `@playwright/test` (`desktop-chromium` 1440x900, `768x880` tablet, and `mobile-chromium` 390x844).
2. **Why they were selected:** Expanded Step 3 onboarding to use multi-column desktop/tablet space comfortably, replaced the generic `Parent` picker option with distinct `Father` and `Mother` options across backend and frontend, and resolved horizontal clipping in `TopBar` and `AssistantBar` on `768px` (`md`) tablet viewports.
3. **Prompt & design notes:** Widened `WelcomeFlow.tsx` Step 3 (`max-w-4xl`, `lg:grid-cols-12`), kept `parent` in backend `RelationshipType` for backward compatibility while exposing `Father` and `Mother` in `RELATIONSHIP_OPTIONS` (`profile.ts`) and escalation/chat matching (`rules.py`, `assistant.py`), updated `TopBar.tsx` and `App.tsx` flex wrapping (`min-w-0`), and added Playwright Test 26.
4. **GenAI vs. human verification:** The human developer flagged cramped desktop onboarding and `768px` tablet clipping during visual QA; GenAI implemented the layout and relationship updates plus `Father`/`Mother` tests; Ruff, strict `mypy`, 83 `pytest` tests (86.09% coverage), `npm run build`, and Playwright Test 26 passed locally.

## 2026-11-30 — Build Step 22: ErrorBoundary, 404 Fallback, Legal/Contact Views & Consumer 3D Landing Page

1. **Tools used:** React 18 ErrorBoundary, pure CSS 3D transforms (`perspective`, `rotateX`/`rotateY` with `prefers-reduced-motion`), Tailwind CSS v3, FastAPI `Settings`, `pytest`, and `@playwright/test`.
2. **Why they were selected:** Prevented blank runtime crashes and unhandled routes, added transparent Privacy and Terms/Disclaimer views alongside an env-driven Contact page backed at runtime, and introduced a fast, CSP-clean consumer landing experience without third-party 3D libraries.
3. **Prompt & design notes:** Added `ErrorBoundary.tsx` around `main.tsx`, `NotFoundView.tsx`, `PrivacyView.tsx`, `TermsView.tsx`, and `ContactView.tsx` reading runtime `contact_email` (`CONTACT_EMAIL` in `config.py`) from `GET /api/v1/auth/config` (with `VITE_CONTACT_EMAIL` completely removed and a clean GitHub Issues fallback). Added `LandingView.tsx` with plain household copy, non-overlapping interactive 3D snapshot cards, logo return navigation in `DesktopNav.tsx` and `TopBar.tsx`, and Playwright Tests 27 and 28.
4. **GenAI vs. human verification:** The human developer reviewed initial technical copy and requested plain-language consumer framing plus removal of build-time `VITE_CONTACT_EMAIL`; GenAI implemented the views, runtime config wiring, and E2E tests; backend checks, `npm run build`, and 55 Playwright E2E checks (1 intentional mobile skip on Test 26) passed locally.

## 2026-11-30 — Build Step 23: Realistic Waking-Hour Windows, User-Owned Daily Routines & Empathetic Tiered Guidance

1. **Tools used:** FastAPI, Pydantic v2, React 18, TypeScript, Tailwind CSS v3, Ruff, `mypy`, `pytest`, `respx`, and `@playwright/test`.
2. **Why they were selected:** Eliminated unrealistic midnight and pre-dawn outdoor/ventilation windows, replaced app-invented baseline schedules with user-owned daily routines editable directly in **Day Plan**, prevented raw `lat, lon` leaks in summaries, and aligned AI/deterministic guidance with empathetic risk framing.
3. **Prompt & design notes:** Updated `rules.py` (`compute_hourly_windows`, `compute_tomorrow_outlook`, `evaluate_safety_flags`) and `HourlyWindow` so general outdoor windows stay in `05:00` to `21:00`, morning in `05:00` to `10:00`, afternoon/evening in `15:00` to `20:30`, cross-ventilation in `06:00` to `20:00`, and daytime peaks in `05:00` to `22:00`. Extended `LifestyleActivity`, `PlanRequest` (`custom_routines`, `location_label`), and built `UserRoutinesEditor.tsx` synced across `DayPlanView.tsx`, `HouseholdView.tsx`, `localStorage`, and Firestore; added offline nearest built-in city matching (`find_nearest_builtin_city`) and coordinate-free summary resolution in `planner.py` and `assistant.py` alongside Good, Moderate/Poor (`If you still go`), and Very Poor/Severe (`If you must step out`) guidance.
4. **GenAI vs. human verification:** Live human testing surfaced `2:00 AM - 3:00 AM` window recommendations, raw `lat, lon` coordinates (`11.22, 75.80`) in the Day Plan summary banner, and missing custom routine editing in **Day Plan**; GenAI implemented the root-cause scheduling engine, routine editor UI, `test_waking_windows_and_routines.py`, and Playwright Test 29; Ruff, strict `mypy`, 87 `pytest` tests (86.02% coverage), `npm run build`, and 57 Playwright E2E tests (1 intentional mobile skip on Test 26) passed locally.
