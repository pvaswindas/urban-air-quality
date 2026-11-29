# VayuSaathi

**VayuSaathi** (`v1.0.0`) is an India-first, GenAI-powered personal environmental health assistant deployed on Google Cloud Run (`asia-south1`). It pairs live ground-station air quality and 48-hour meteorological forecasts with deterministic Indian National Air Quality Index (CPCB NAQI) and carbon monoxide safety rules, household- and pet-aware Gemini planning, instant activity verdicts, and a grounded conversational assistant.

**Live app:** [https://vayusaathi-276128606538.asia-south1.run.app/](https://vayusaathi-276128606538.asia-south1.run.app/)

## Core capabilities

- **Consumer 3D Landing & Adaptive Onboarding:** Atmospheric pure CSS 3D preview showcase ([`LandingView.tsx`](frontend/src/views/LandingView.tsx)) with `Start your setup` (3-step permission-first onboarding combining Firebase Google Sign-In and Guest Mode with `X-Guest-ID` migration) and instant `Try live without setup` Guest Mode bypass, 1-tap GPS or unified `City, State` autocomplete, `Father` and `Mother` relationship chips (`RelationshipPicker.tsx`), and 6 Household & Pets options.
- **4-View Adaptive Assistant Shell & Resilience Pages:** Responsive React shell switching across **Today**, **Day Plan**, **Places**, and **Household / My Setup**, featuring a compact 52px mobile header, bottom-sheet Location Switcher (`LocationSwitcherSheet.tsx`), zero-token **"Before you step out"** carry checklist, plain-English metric explainers, React `ErrorBoundary`, `NotFoundView` (404), **Privacy**, **Terms**, and runtime-configured **Contact** views.
- **Realistic Waking-Hour Scheduling & User-Owned Routines:** Filters 24-hour forecasts into human waking hours (`05:00` to `21:00` general outdoor, `05:00` to `10:00` morning, `15:00` to `20:30` afternoon/evening, `06:00` to `20:00` cross-ventilation) and lets users create, edit, and remove custom daily routines directly in **Day Plan** (`UserRoutinesEditor.tsx`), synced with **Household**, `localStorage`, and Firestore.
- **Empathetic Grounded Planning & Conversational Assistant:** Combines `POST /api/v1/plan` and `POST /api/v1/assistant/chat` (protected by a zero-token gatekeeper for greetings/off-topic prompts) to deliver tiered Good, Moderate/Poor (`"If you still go"`), and Very Poor/Severe (`"If you must step out"`) guidance with optional waking-hour alternatives, direct health-impact explanations, and 1-tap **Save to Day Plan** persistence.
- **Precision Location Intelligence & Resilience:** Pairs OpenAQ v3 telemetry with Haversine distance, Open-Meteo 48-hour forecasts, async retries, and 15-minute `TTLCache` plus `LRUCache` stale fallbacks across saved places, concurrent Multi-Place Day Timelines, >30 km travel alerts, and offline Indian city matching (avoiding raw `lat, lon` leaks in summaries).
- **Security Hardening & Zero-LLM Quick Verdicts:** Enforces caller-ownership checks on `/api/v1/memory/*`, ignored body `user_id` overrides on `/api/v1/plan`, 24 to 64 character one-time guest migration, rightmost `X-Forwarded-For` sliding-window rate limiting, 1 MiB bounded HTTP responses, HSTS/CSP/`Cache-Control: no-store` headers, instant deterministic `Go` / `Modify` / `Skip` Quick Verdicts, and 7-day exposure check-ins.

## Architecture

```mermaid
flowchart LR
  UI["React 18 + TypeScript 4-View Assistant + Firebase Auth"] -->|/api/v1/*| API["FastAPI on Cloud Run (asia-south1): Rate Limiter, Security Headers, Cloud Logging"]
  API --> EXT["OpenAQ v3 + Open-Meteo 48h + Nominatim (TTL Cached)"]
  API --> RULES["CPCB NAQI + Deterministic Household, Verdict & Proactive Engine"]
  API --> GENAI["Env-Driven Gemini Flash (Primary -> Fallback -> Deterministic Fallback)"]
  API --> DB["Firestore Native (asia-south1) + In-Memory Fallback"]
```

## API endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` | Readiness check reporting storage backend and configuration flags |
| `GET` | `/api/v1/auth/config` | Public Firebase Web SDK configuration and optional runtime `contact_email` |
| `GET` | `/api/v1/conditions` | Live or fallback CPCB NAQI, WHO comparison, weather, 48h outlook, and safety flags |
| `POST` | `/api/v1/plan` | Household-, routine-, and gear-grounded daily safety plan (Gemini + deterministic fallback) |
| `POST` | `/api/v1/verdict` | Instant deterministic `Go` / `Modify` / `Skip` activity verdict |
| `POST` | `/api/v1/assistant/chat` | Grounded conversational assistant returning a reply, optional saveable plan card, and follow-up chips |
| `GET` | `/api/v1/locations/search` | Forward `City, State` place autocomplete search |
| `GET` | `/api/v1/locations/reverse` | Reverse geocoding from GPS coordinates to neighborhood and city |
| `GET` | `/api/v1/account/me` | Current actor profile setup and 7-day exposure summary |
| `PUT` | `/api/v1/account/setup` | Create or update household members, pets, home gear, routines, and saved places |
| `POST` | `/api/v1/account/migrate-guest` | Migrate anonymous guest setup, saved plans, places, and check-ins into a signed-in Google account |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/v1/account/places` | Manage user-scoped saved places (supports `PUT` and `DELETE` by `{place_id}`) |
| `GET` | `/api/v1/account/timeline` | Concurrent multi-place air-quality timeline and away-from-home travel alert |
| `GET` / `POST` / `DELETE` | `/api/v1/account/saved-plans` | Persist and manage up to 12 saved assistant plan adjustments (`DELETE` by `{plan_id}`) |
| `GET` / `PUT` / `POST` | `/api/v1/memory/{user_id}` | Read profile and trailing 7-day summary (`PUT .../profile`, `POST .../checkin`) |

## Local development

Copy `.env.example` to `.env` and configure optional keys (`GEMINI_API_KEY`, `OPENAQ_API_KEY`, `CONTACT_EMAIL`, Firebase Web/Project settings). When optional keys are omitted, the backend runs locally using in-memory storage and deterministic rule fallbacks.

### Backend

```bash
cd backend
uv venv
uv pip install -e ".[dev]"
.venv/bin/uvicorn app.main:app --reload --port 8000
```

### Frontend

```bash
cd frontend
npm ci
npm run dev
```

Vite proxies `/api` requests to `http://localhost:8000`.

## Verification

### Backend checks (87 tests, >=80% coverage, 86.02%)

```bash
cd backend
.venv/bin/ruff check app tests
.venv/bin/ruff format --check app tests
.venv/bin/mypy app
.venv/bin/pytest --cov=app --cov-fail-under=80
```

### Frontend production build and Playwright E2E (57 checks passed across desktop `1440x900` and mobile `390x844`, 1 desktop-only check skipped on mobile)

```bash
cd frontend
npm run build
E2E_PORT=8001 npm run test:e2e
```

## Documentation

- [Architecture and prompt flow](docs/ARCHITECTURE_AND_PROMPT_FLOW.md): System diagram, data ingestion caches, waking-hour NAQI rules, Gemini prompt guardrails, and security architecture.
- [GenAI usage and verification](docs/GENAI_USAGE.md): Product AI boundaries, development workflow, and human vs. AI verification summary.
- [Project log](docs/PROJECT_LOG.md): Chronological engineering log covering Milestone 1 through Build Step 23.

## CI/CD and Cloud Run

- **CI ([ci.yml](.github/workflows/ci.yml)):** Runs Ruff lint and format checks, strict `mypy`, `pytest` (`>=80%` coverage), and `npm run build` on pushes and pull requests.
- **CD ([cd.yml](.github/workflows/cd.yml)):** Builds and deploys the multi-stage Docker container to Cloud Run (`asia-south1`) via Workload Identity Federation after CI passes on `main`, preserving Cloud Run environment variables and Secret Manager bindings.
