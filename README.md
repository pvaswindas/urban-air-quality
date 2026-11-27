# VayuSaathi

**VayuSaathi** (`v1.0.0`) is an India-first, GenAI-powered personal environmental health assistant deployed on Google Cloud Run (`asia-south1`). It pairs live ground-station air quality and 48-hour meteorological forecasts with deterministic Indian National Air Quality Index (CPCB NAQI) and carbon monoxide safety rules, household- and pet-aware Gemini planning, instant activity verdicts, and a grounded conversational assistant.

**Live app:** [https://vayusaathi-276128606538.asia-south1.run.app/](https://vayusaathi-276128606538.asia-south1.run.app/)

## Core capabilities

- **Welcome & Adaptive Onboarding:** 3-step permission-first onboarding combining Firebase Google Sign-In and Guest Mode (`X-Guest-ID` with automatic guest-to-Google data migration), 1-tap GPS or unified live `City, State` autocomplete, and a 6-card Household & Pets setup (`Just me`, `With partner`, `Family with kids`, `With parents / seniors`, `Kids & parents (Joint family)`, `Roommates / PG / Hostel`, plus `Dogs`, `Cats`, `Birds`, and `Other pets`).
- **4-View Adaptive Assistant Shell:** Responsive React shell switching cleanly across **Today**, **Day Plan**, **Places**, and **Household** (dynamically labeled **My Setup** for solo users), using a persistent desktop rail, mobile bottom navigation bar, bottom-sheet modals, plain-English pollutant/weather explainers, and 12-hour local times.
- **Grounded Conversational Assistant:** Interactive prompt bar on **Today** and adjust trigger on **Day Plan** backed by `POST /api/v1/assistant/chat`, returning replies grounded in live conditions, 48-hour outlook, and saved routines, with realistic trade-offs, direct health-impact explanations, and 1-tap **Save to Day Plan** persistence in Firestore.
- **48-Hour Today-vs-Tomorrow Outlook & Per-Member Routines:** Computes Tomorrow comparisons from 48-hour Open-Meteo series and evaluates **Weekday** vs. **Weekend** schedules across per-member roles (`Infant / Toddler`, commuters, students, seniors), transport modes (two-wheeler, auto-rickshaw, school bus, transit), Indian home appliances and indoor sources (`Desert Air Cooler`, `Standard Split AC`, `Incense / Mosquito Coils`, `Cloth / Surgical Mask`, HEPA purifiers, solid-fuel stoves), and pet-care guidance.
- **Precision Location Intelligence:** Combines OpenAQ v3 ground-station telemetry with Haversine distance, Open-Meteo 48-hour air/weather forecasts, and Nominatim reverse geocoding across saved places (`Home`, `Office`, `Gym`, `School`, `Park`, `College / Daycare`, `Cafe`, `Mall`, `Custom`), non-destructive Explore Mode, concurrent Multi-Place Day Timelines, and away-from-home travel alerts (>30 km from `Home`).
- **Instant Deterministic Quick Verdicts & 7-Day Memory:** Delivers zero-LLM `Go` / `Modify` / `Skip` decisions (`Go for a run`, `Open windows`, `Two-wheeler`, `Kids outdoor play`, `Evening walk`) alongside trailing 7-day exposure and symptom check-ins stored in Firestore Native mode.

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
| `GET` | `/api/v1/auth/config` | Public Firebase Web SDK configuration for Google Sign-In |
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

Copy `.env.example` to `.env` and configure optional keys (`GEMINI_API_KEY`, `OPENAQ_API_KEY`, Firebase Web/Project settings). When optional keys are omitted, the backend runs locally using in-memory storage and deterministic rule fallbacks.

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

### Backend checks (69 tests, >=80% coverage)

```bash
cd backend
.venv/bin/ruff check app tests
.venv/bin/ruff format --check app tests
.venv/bin/mypy app
.venv/bin/pytest --cov=app --cov-fail-under=80
```

### Frontend production build and Playwright E2E (46 checks across desktop `1440x900` and mobile `390x844`)

```bash
cd frontend
npm run build
E2E_PORT=8001 npm run test:e2e
```

## CI/CD and Cloud Run

- **CI ([ci.yml](.github/workflows/ci.yml)):** Runs Ruff lint and format checks, strict `mypy`, `pytest` (`>=80%` coverage), and `npm run build` on pushes and pull requests.
- **CD ([cd.yml](.github/workflows/cd.yml)):** Builds and deploys the multi-stage Docker container to Cloud Run (`asia-south1`) via Workload Identity Federation after CI passes on `main`, preserving Cloud Run environment variables and Secret Manager bindings.
