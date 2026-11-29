"""In-memory sliding-window per-IP rate limiter for VayuSaathi API routes."""

import ipaddress
import math
import time
from collections import deque

from fastapi import Request

WINDOW_SECONDS = 60.0
_CLEANUP_INTERVAL_CALLS = 100
_STALE_BUCKET_THRESHOLD = 256


class SlidingWindowRateLimiter:
    """Zero-dependency sliding-window rate limiter keyed by (client_ip, bucket)."""

    def __init__(self) -> None:
        """Initialize empty request timestamp buckets."""
        self._buckets: dict[tuple[str, str], deque[float]] = {}
        self._check_count = 0

    def clear(self) -> None:
        """Reset all rate-limit buckets."""
        self._buckets.clear()
        self._check_count = 0

    def _cleanup_stale(self, now: float) -> None:
        """Evict expired entries to keep memory bounded."""
        cutoff = now - WINDOW_SECONDS
        stale_keys = [
            key
            for key, timestamps in self._buckets.items()
            if not timestamps or timestamps[-1] < cutoff
        ]
        for key in stale_keys:
            del self._buckets[key]

    def check(
        self,
        *,
        client_ip: str,
        bucket: str,
        limit: int,
    ) -> tuple[bool, int]:
        """Record a request if under limit, or return retry-after seconds.

        Args:
            client_ip: Extracted client IP address.
            bucket: Route bucket name (for example, 'plan' or 'default').
            limit: Maximum allowed requests per 60-second window.

        Returns:
            Tuple of (allowed, retry_after_seconds).
        """
        if limit <= 0:
            return False, int(WINDOW_SECONDS)

        now = time.monotonic()
        self._check_count += 1
        if (
            self._check_count % _CLEANUP_INTERVAL_CALLS == 0
            or len(self._buckets) > _STALE_BUCKET_THRESHOLD
        ):
            self._cleanup_stale(now)

        key = (client_ip, bucket)
        timestamps = self._buckets.setdefault(key, deque())
        cutoff = now - WINDOW_SECONDS
        while timestamps and timestamps[0] <= cutoff:
            timestamps.popleft()

        if len(timestamps) >= limit:
            retry_after = max(1, math.ceil(WINDOW_SECONDS - (now - timestamps[0])))
            return False, retry_after

        timestamps.append(now)
        return True, 0


_rate_limiter = SlidingWindowRateLimiter()


def reset_rate_limiter() -> None:
    """Clear all sliding-window rate-limit state (used in tests)."""
    _rate_limiter.clear()


def extract_client_ip(request: Request) -> str:
    """Extract the client IP from X-Forwarded-For or the socket peer address.

    Args:
        request: Incoming FastAPI/Starlette request.

    Returns:
        Validated IP string, or 'unknown' if unavailable.
    """
    forwarded_for = request.headers.get("x-forwarded-for", "")
    if forwarded_for:
        for raw_part in reversed(forwarded_for.split(",")):
            candidate = raw_part.strip()
            if not candidate:
                continue
            try:
                ipaddress.ip_address(candidate)
                return candidate
            except ValueError:
                continue

    if request.client is not None and request.client.host:
        return request.client.host
    return "unknown"


def check_rate_limit(
    *,
    client_ip: str,
    bucket: str,
    limit: int,
) -> tuple[bool, int]:
    """Check and update the global sliding-window rate limiter.

    Args:
        client_ip: Client IP address.
        bucket: Rate-limit bucket identifier.
        limit: Maximum requests allowed per 60-second window.

    Returns:
        Tuple of (allowed, retry_after_seconds).
    """
    return _rate_limiter.check(client_ip=client_ip, bucket=bucket, limit=limit)
