"""Shared pytest fixtures for test isolation."""

from collections.abc import Iterator

import pytest

from app.core.rate_limit import reset_rate_limiter
from app.services.planner import reset_gemini_cooldowns


@pytest.fixture(autouse=True)
def _reset_global_rate_limiter() -> Iterator[None]:
    """Reset the in-memory sliding-window rate limiter and Gemini cooldowns."""
    reset_rate_limiter()
    reset_gemini_cooldowns()
    yield
    reset_rate_limiter()
    reset_gemini_cooldowns()
