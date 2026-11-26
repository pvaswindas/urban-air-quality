# VayuSaathi

An India-first urban air quality and winter health assistant deployed on Google Cloud Run (`asia-south1`). VayuSaathi combines live ground-station telemetry, deterministic CPCB National Air Quality Index (NAQI) and winter carbon monoxide safety rules, 7-day exposure memory, and Gemini-grounded daily routine planning.

**Live app:** [https://vayusaathi-276128606538.asia-south1.run.app/](https://vayusaathi-276128606538.asia-south1.run.app/)

## Architecture

```mermaid
flowchart LR
  UI["React 18 + TypeScript + Tailwind\n3D Canvas Atmosphere & Bento UI"] -->|POST /api/v1/plan\nGET /api/v1/memory| API["FastAPI on Cloud Run (asia-south1)\nRate Limiter + X-Request-ID + Security Headers"]
  API --> AQ["OpenAQ v3 (25 km)\n+ Open-Meteo AQ Fallback"]
  API --> WX["Open-Meteo Weather\n& Geocoding (15m TTL Cache)"]
  API --> RULES["CPCB NAQI + WHO 2021\n& Cold/CO Safety Rules"]
  API --> GENAI["Env-Driven Gemini Flash\nPrimary -> Fallback -> Deterministic"]
  API --> DB["Firestore Native Mode\n(+ In-Memory Fallback)"]
```

## API endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/healthz` | Fast readiness check reporting storage and key configuration booleans |
| `GET` | `/api/v1/health` | Service version, environment, and UTC timestamp |
| `GET` | `/api/v1/conditions` | Live/fallback CPCB NAQI, WHO multiple, weather, 24h forecast, and safety flags |
| `POST` | `/api/v1/plan` | Grounded daily safety routine tailored to profile, heating, and 7-day memory |
| `GET` | `/api/v1/memory/{user_id}` | Synced profile and trailing 7-day exposure summary |
| `PUT` | `/api/v1/memory/{user_id}/profile` | Save or update user preferences |
| `POST` | `/api/v1/memory/{user_id}/checkin` | Log or update today's outdoor exposure and symptoms |

## Local development

Copy `.env.example` to `.env` and fill in optional API keys (`GEMINI_API_KEY`, `OPENAQ_API_KEY`). The app runs cleanly with deterministic fallbacks when keys are omitted.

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

## Quality checks

```bash
cd backend
.venv/bin/ruff check app tests
.venv/bin/ruff format --check app tests
.venv/bin/mypy app
.venv/bin/pytest --cov=app --cov-fail-under=80
```

```bash
cd frontend
npm run build
```

## CI/CD & Cloud Run

- **CI ([ci.yml](file:///home/aswin/code/urban-air-assistant/.github/workflows/ci.yml)):** Runs Ruff, strict `mypy`, `pytest` (≥80% coverage), and `npm run build` on pushes and pull requests.
- **CD ([cd.yml](file:///home/aswin/code/urban-air-assistant/.github/workflows/cd.yml)):** Deploys the single multi-stage Docker container to Cloud Run (`asia-south1`) via Workload Identity Federation after `CI` succeeds on `main`, preserving Cloud Run environment variables and Secret Manager bindings.
