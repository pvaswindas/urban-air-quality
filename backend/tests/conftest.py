"""Shared pytest fixtures for test isolation."""

from collections.abc import Iterator

import pytest

from app.core.rate_limit import reset_rate_limiter


@pytest.fixture(autouse=True)
def _reset_global_rate_limiter() -> Iterator[None]:
    """Reset the in-memory sliding-window rate limiter around every test."""
    reset_rate_limiter()
    yield
    reset_rate_limiter()
