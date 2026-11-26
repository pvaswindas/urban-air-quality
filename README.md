# VayuSaathi

VayuSaathi is an India-first urban air quality and winter health assistant built with FastAPI, React, TypeScript, and Tailwind CSS for Google Cloud Run (`asia-south1`).

## Architecture

- **Backend (`backend/`):** Python 3.12+ FastAPI service exposing `/api/v1/health`, standard JSON error envelopes (`{"error": {"code": "...", "message": "..."}}`), and static SPA serving when `frontend/dist` exists.
- **Frontend (`frontend/`):** Mobile-first React 18 + TypeScript + Vite + Tailwind CSS v3 application that polls `/api/v1/health` with `aria-live="polite"` and displays a persistent non-medical-advice notice.
- **Packaging (`Dockerfile`):** Multi-stage build using `node:20-slim` for `frontend/dist` and `python:3.12-slim` running Uvicorn as a non-root user on `0.0.0.0:${PORT:-8080}`.
- **CI (`.github/workflows/ci.yml`):** Runs `ruff check`, `ruff format --check`, `mypy app`, `pytest --cov=app --cov-fail-under=80`, and `npm ci && npm run build`.

## Environment variables

Copy `.env.example` to `.env` for local development. `/api/v1/health` works with safe defaults and requires no live API keys.

| Variable | Description | Default |
| --- | --- | --- |
| `APP_ENV` | Deployment environment name | `development` |
| `GEMINI_API_KEY` | Google AI Studio API key | `""` |
| `GEMINI_PRIMARY_MODEL` | Primary Gemini model ID | `gemini-3.8-flash` |
| `GEMINI_FALLBACK_MODEL` | Fallback Gemini model ID | `gemini-3.5-flash-lite` |
| `OPENAQ_API_KEY` | OpenAQ v3 API key | `""` |
| `GCP_PROJECT_ID` | Google Cloud project ID | `""` |
| `FIRESTORE_ENABLED` | Enable Firestore persistence | `false` |

## Local development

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
npm install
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
