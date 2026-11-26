# Git, Logging & Documentation Rules

- **No AI Git Commits:** NEVER execute `git add`, `git commit`, `git push`, or branch mutations. After finishing a milestone, output a suggested Conventional Commit message (e.g., `feat(rules): add Indian NAQI calculator and WHO gap check`) for the human to review and commit.
- **Continuous Work Logging:** After completing any feature or prompt refinement, append a brief entry to `docs/PROJECT_LOG.md` documenting:
  1. Tools used.
  2. Why they were selected.
  3. How prompts evolved (if applicable).
  4. What GenAI handled vs. what the human designed/verified.
- **README Maintenance:** Keep `README.md` synced with architecture, local run commands, env vars, testing commands, and the live Cloud Run URL.
