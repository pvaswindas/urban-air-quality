# VayuSaathi

An India-first, GenAI-powered urban air quality and winter health assistant deployed on Google Cloud Run (`asia-south1`). VayuSaathi pairs live ground-station telemetry with deterministic Indian National Air Quality Index (NAQI) and winter carbon monoxide safety rules, household-aware Gemini planning, instant activity verdicts, and multi-place daily timelines.

**Live app:** [https://vayusaathi-276128606538.asia-south1.run.app/](https://vayusaathi-276128606538.asia-south1.run.app/)

## Core capabilities

- **Precision location engine:** Live GPS coordinates with Nominatim reverse geocoding, Haversine sensor distance, saved places (`Home`, `Office`, `Gym`, `School`, `Cafe`, `Mall`, `Custom`), and non-destructive Explore Mode.
- **Identity & Guest Mode:** Firebase Google Sign-In with automatic guest-to-account migration alongside zero-friction Guest Mode (`X-Guest-ID`).
- **Household & gear personalization:** Household member profiles with age brackets and respiratory/cardiovascular sensitivities, indoor/personal gear tracking (plus custom items), and lifestyle schedules.
- **1-tap Quick Verdicts:** Instant deterministic `Go` / `Modify` / `Skip` checks (`Go for a run`, `Open windows`, `Two-wheeler`, `Kids outdoor play`, `Evening walk`) tailored to live conditions, household risks, and home gear.
- **Multi-Place Day Timeline & Travel Detection:** Concurrent air-quality evaluation across saved places for their typical visiting hours, plus contextual travel alerts when live GPS is more than 30 km from saved `Home`.
- **Grounded daily planning & 7-day memory:** Env-driven Gemini Flash daily routines with deterministic safety fallbacks and 7-day exposure/symptom check-ins persisted in Firestore Native mode.
- **Mobile-first UI:** Responsive glassmorphic layout with `Plus Jakarta Sans` typography, `tabular-nums` metrics, bottom navigation bar (`Today`, `Places`, `Household`, `Profile`), and native-style mobile bottom sheets.

## Architecture

```mermaid
flowchart LR
  UI["React 18 + TypeScript Mobile-First UI\n+ Firebase Auth"] -->|/api/v1/*| API["FastAPI on Cloud Run (asia-south1)\nRate Limiter + Security Headers + Cloud Logging"]
  API --> EXT["OpenAQ v3 + Open-Meteo\n+ Nominatim (TTL Cached)"]
  API --> RULES["CPCB NAQI + Deterministic\nHousehold & Verdict Engine"]
  API --> GENAI["Env-Driven Gemini Flash\nPrimary -> Fallback -> Deterministic"]
  API --> DB["Firestore Native (asia-south1)\n(+ In-Memory Fallback)"]
```

## API endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` | Readiness check reporting storage backend and configuration booleans |
| `GET` | `/api/v1/health` | Service version, environment, and UTC timestamp |
| `GET` | `/api/v1/auth/config` | Public Firebase Web SDK configuration for Google Sign-In |
| `GET` | `/api/v1/conditions` | Live or fallback CPCB NAQI, WHO comparison, weather, 24h forecast, and safety flags |
| `POST` | `/api/v1/plan` | Household- and lifestyle-grounded daily safety routine (Gemini + deterministic fallback) |
| `POST` | `/api/v1/verdict` | Instant deterministic `Go` / `Modify` / `Skip` activity verdict |
| `GET` | `/api/v1/locations/search` | Forward place autocomplete search |
| `GET` | `/api/v1/locations/reverse` | Reverse geocoding from GPS coordinates to neighborhood and city |
| `GET` | `/api/v1/account/me` | Current actor setup and 7-day exposure summary |
| `PUT` | `/api/v1/account/setup` | Create or update household members, home gear, and lifestyle setup |
| `POST` | `/api/v1/account/migrate-guest` | Migrate anonymous guest setup and check-ins into a signed-in account |
| `GET` / `POST` | `/api/v1/account/places` | List or create user-scoped saved places (supports `PUT` and `DELETE` by `{place_id}`) |
| `GET` | `/api/v1/account/timeline` | Concurrent multi-place day timeline and away-from-home travel alert |
| `GET` | `/api/v1/memory/{user_id}` | Synced profile and trailing 7-day exposure summary (supports `/profile` and `/checkin`) |

## Local development

Copy `.env.example` to `.env` and set optional keys (`GEMINI_API_KEY`, `OPENAQ_API_KEY`, Firebase Web/Project settings). The app runs locally with in-memory storage and deterministic fallbacks when optional keys are omitted.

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

### Backend checks

```bash
cd backend
.venv/bin/ruff check app tests
.venv/bin/ruff format --check app tests
.venv/bin/mypy app
.venv/bin/pytest --cov=app --cov-fail-under=80
```

### Frontend build & Playwright E2E

```bash
cd frontend
npm run build
E2E_PORT=8001 npm run test:e2e
```

## CI/CD & Cloud Run

- **CI ([ci.yml](file:///home/aswin/code/urban-air-assistant/.github/workflows/ci.yml)):** Runs Ruff, strict `mypy`, `pytest` (≥80% coverage), and `npm run build` on pushes and pull requests.
- **CD ([cd.yml](file:///home/aswin/code/urban-air-assistant/.github/workflows/cd.yml)):** Deploys the multi-stage Docker container to Cloud Run (`asia-south1`) via Workload Identity Federation after `CI` succeeds on `main`, preserving Cloud Run environment variables and Secret Manager bindings.
