# Python Style Rules (Google Python Style Guide + FastAPI Idioms)

- **Formatter & Linter:** Ruff (`line-length = 88`, docstring `convention = "google"`).
- **Typing:** Strict `mypy` on `backend/app/`. Every function parameter and return type must be annotated. Avoid `Any`.
- **Docstrings:** Use Google-style docstrings on all modules, classes, and public functions/endpoints (`Args:`, `Returns:`, `Raises:`).
- **Safety & Idioms:**
  - Never use mutable default arguments (`[]`, `{}`).
  - Catch specific exceptions only; never use bare `except:`.
  - Use `logging` (structured) instead of `print()`.
  - Standard FastAPI imports (`from fastapi import FastAPI, Depends, HTTPException`) are permitted.
  - Keep functions focused (<50 lines where practical) and separate I/O from pure rule logic.
