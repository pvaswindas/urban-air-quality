# Project Agent Rules — Urban Air Quality Assistant (PromptWars Challenge 6)

You are collaborating on an India-first, GenAI-powered Urban Air Quality & Winter Health Assistant deployed on Google Cloud Run (`asia-south1`).

## Non-Negotiable Directives

1. **Read modular rules before coding:** Always follow the files in `.agents/rules/`.
2. **Manual Git commits only:** NEVER run `git commit`, `git push`, or `git tag`. The human developer reviews and commits all changes.
3. **Secrets hygiene:** NEVER hardcode API keys, tokens, or credentials. Read all secrets from environment variables and document placeholders in `.env.example`.
4. **Evidence & safety first:** Never invent AQI stats, API limits, or medical claims. Follow `.agents/rules/safety-domain.md` strictly.
5. **Quality gates:** Every backend change must pass `ruff check`, `ruff format --check`, `mypy`, and `pytest` (≥80% coverage).

## Modular Rule Index

- `.agents/rules/architecture.md` — Stack, folder layout, Cloud Run packaging, APIs, caching, fallbacks.
- `.agents/rules/python-style.md` — Google Python Style Guide + FastAPI idioms, typing, docstrings.
- `.agents/rules/frontend-style.md` — Google TypeScript Style Guide, React/Vite/Tailwind, mobile-first a11y.
- `.agents/rules/docs-and-ui-style.md` — Google Developer Documentation Style Guide for README, docs, and UI copy.
- `.agents/rules/safety-domain.md` — Indian NAQI, WHO gap, cold/CO safety, medical disclaimers, citations.
- `.agents/rules/testing-ci.md` — Automated test targets, mocked APIs, coverage, GitHub Actions CI.
- `.agents/rules/git-docs.md` — Manual commit workflow, conventional commit suggestions, and AI work-logging.
