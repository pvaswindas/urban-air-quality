# Testing & CI Rules

- **Tooling:** `pytest`, `pytest-asyncio`, `pytest-cov`, `httpx` (`ASGITransport`), and `respx` for mocking external HTTP APIs.
- **Coverage Target:** ≥80% line coverage on `backend/app/`.
- **Strict Isolation:** Automated tests must NEVER call live OpenAQ, Open-Meteo, Firestore, or Gemini endpoints. Mock all external I/O.
- **Mandatory Test Targets:**
  1. Indian NAQI piecewise breakpoint math and WHO 24-hour gap flags.
  2. OpenAQ outage → Open-Meteo fallback and Severe-station dropout warning.
  3. Cold-wave & CO safety triggers for clean, cold Indian cities.
  4. Personalization divergence (proving a solo two-wheeler commuter and a Delhi joint family receive distinct plans and zero 7-day repeats).
  5. Health endpoint (`/health`) and schema validation errors.
- **CI Workflow:** `.github/workflows/ci.yml` must run `ruff check`, `ruff format --check`, `mypy`, `pytest --cov`, and `npm run build` on every push and PR.
