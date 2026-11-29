# Generative AI usage and engineering workflow

VayuSaathi uses Generative AI in two distinct capacities: as a grounded product capability inside the application, and as an engineering collaborator during local development.

## 1. GenAI inside the product

### Where Gemini is called

- **Daily routine synthesis ([`backend/app/services/planner.py`](../backend/app/services/planner.py)):** Generates personalized daily safety summaries and chronological `RoutineBlock` recommendations grounded in live conditions, 48-hour outlooks, user-owned routines, household member alerts, appliances, pets, and trailing 7-day exposure check-ins.
- **Grounded conversational assistant ([`backend/app/services/assistant.py`](../backend/app/services/assistant.py)):** Answers follow-up questions about changing plans, specific waking hours, errands, or comparing today vs. tomorrow, optionally proposing a single saveable `SavedAssistantPlan` adjustment card and contextual follow-up chips.

### Guardrails and reliability architecture

- **Structured JSON contracts:** Both `generate_daily_plan` and `run_assistant_chat` enforce Pydantic v2 schemas (`GeminiPlanDraft` and `_GeminiAssistantDraft`) via `response_mime_type="application/json"` with `max_output_tokens=1024` and a 15-second timeout.
- **Environment-driven model cascade:** `_build_candidate_models` tries `GEMINI_PRIMARY_MODEL` then `GEMINI_FALLBACK_MODEL` on errors or HTTP 429 quota limits, falling back seamlessly to deterministic rule-engine outputs (`build_deterministic_fallback_plan` and `_build_deterministic_assistant_reply`) whenever API keys are absent or upstream calls fail.
- **Zero-token gatekeeper:** `_run_zero_token_gatekeeper` handles greetings and off-topic messages locally in Python, saving API quota and latency before touching Gemini.
- **Deterministic safety floor:** All NAQI scoring (`naqi.py`), waking-hour filtering (`rules.py`), N95 requirements, cold/CO alerts, emergency helpline triggers (`112`, `108`, `1800-116-117`), and 1-tap verdicts (`verdict.py`) run deterministically. Post-generation scrubbers (`_apply_safety_guardrails` and `_apply_assistant_guardrails`) verify mask guidance, inject CO warnings when needed, and rewrite accidental ISO-8601 timestamps into 12-hour local time.

## 2. GenAI during development

### Development setup and rules

- **Agent workspace:** Developed using the Antigravity CLI (`agy`) guided by [`GEMINI.md`](../GEMINI.md) and modular rule files under `.agents/rules/` covering architecture, Python and TypeScript style guides, documentation copy standards, air-quality safety rules, testing targets, and manual Git discipline.
- **Structured prompting pattern (ART):** Engineering requests followed explicit **ACT AS / REQUEST / TERMS** framing, bounding scope to concrete files, specifying backward-compatibility constraints, prohibiting hardcoded secrets or personal emails, and mandating post-edit test gates (`ruff check`, `ruff format --check`, `mypy`, `pytest --cov=app --cov-fail-under=80`, `npm run build`, and live Playwright E2E checks).

## 3. Human vs. AI verification

### What AI accelerated

- **Full-stack scaffolding and iteration:** Rapidly structured the FastAPI modular router/service/rule layers, Pydantic v2 schemas, Firestore `MemoryStore` protocol, React 4-view shell, bottom sheets, and interactive CSS 3D landing page.
- **Automated test expansion:** Authored and maintained unit, mocked API (`respx`), security regression (`test_step20_security_hardening.py`), waking-hour scheduling (`test_waking_windows_and_routines.py`), and 29 desktop/mobile Playwright E2E journeys ([`frontend/e2e/vayusaathi.spec.ts`](../frontend/e2e/vayusaathi.spec.ts)).
- **Security remediation and documentation:** Implemented static-audit fixes across IDOR checks, header parsing, response byte limits, CSP headers, and technical documentation.

### What the human developer directed, caught, and verified

- **Cloud infrastructure and credentials:** Provisioned the GCP project, Firestore Native database, Secret Manager bindings, Cloud Run service (`asia-south1`), Workload Identity Federation for GitHub Actions, Firebase Auth project settings, and separated free-tier API keys without exposing secrets in the repository.
- **Real-device UX and domain quality audits:** Tested the live application directly and caught critical usability issues missed by happy-path mocks:
  - Crowded mobile headers stealing vertical viewport space on `390px` screens (leading to the 52px header and Location Switcher sheet in Step 19).
  - Desktop onboarding cramming and `768px` tablet horizontal clipping in `TopBar` and `AssistantBar` (fixed in Step 21).
  - Overly technical landing page copy and build-time `VITE_CONTACT_EMAIL` coupling (replaced with plain household copy and runtime `CONTACT_EMAIL` in Step 22).
  - Mathematically cleanest `2:00 AM - 3:00 AM` window suggestions, raw `lat, lon` coordinate strings (`11.22, 75.80`) leaking into Day Plan summaries, and rigid bans without `"If you still go"` precautions or user-owned schedules (resolved root-cause in Step 23).
- **Security review and release control:** Triggered targeted security audits across authentication, LLM prompt boundaries, middleware, and frontend rendering, verified all quality gates locally, and maintained strict manual review before every `git commit` and push.
