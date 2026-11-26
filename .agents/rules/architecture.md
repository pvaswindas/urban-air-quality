# Architecture & Infrastructure Rules

## Core Stack

- **Packaging:** Single multi-stage `Dockerfile` (Node builds `frontend/dist`; Python 3.12-slim serves FastAPI + static UI on `$PORT`, default `8080`).
- **Backend:** Python 3.12+, FastAPI, Pydantic v2, `httpx` (async), `cachetools` (in-memory TTL cache).
- **Frontend:** React + TypeScript + Vite + Tailwind CSS (English-only, mobile-first).
- **Database:** GCP Firestore (Native Mode) via Cloud Run IAM for optional accounts, household profiles, and 7-day plan history. Never use SQLite for persistent data on Cloud Run.
- **GenAI:** `google-genai` SDK using `gemini-3.8-flash` (primary) with automatic fallback to `gemini-3.5-flash-lite` on `429`/quota errors, and deterministic rule-engine fallback if both fail.

## Backend Layering

- `backend/app/routers/` — HTTP endpoints only; no business logic or direct external API calls.
- `backend/app/services/` — External integrations (OpenAQ v3, Open-Meteo, Firestore, Gemini) with timeouts and TTL caching.
- `backend/app/rules/` — Pure, deterministic functions (Indian NAQI math, WHO gap, cold/CO triggers, monitor-outage detector, exposure score).
- `backend/app/schemas/` — Pydantic v2 request/response models.
- `backend/app/core/` — Config (`pydantic-settings`), logging, and error handlers.

## Data, JSON & Shell Standards

- **Data pipeline:** OpenAQ v3 (ground µg/m³ for local Indian NAQI) → Open-Meteo (zero-key weather, cold thresholds, forecasts, global city fallback). Always tag Open-Meteo AQ as `"modelled_estimate"`.
- **JSON Style (Google JSON Guide):** Use consistent `camelCase` or `snake_case` per boundary (FastAPI JSON uses `snake_case` consistently), standard error envelope `{"error": {"code": "...", "message": "..."}}`, and ISO-8601 UTC/IST timestamps.
- **Shell scripts (Google Shell Guide):** Start with `#!/usr/bin/env bash` and `set -euo pipefail`; quote all variable expansions (`"$VAR"`).
