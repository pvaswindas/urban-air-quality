"""Shared async HTTP GET helper with short retry backoff for transient errors."""

import asyncio
from collections.abc import Mapping

import httpx

_RETRY_DELAYS: tuple[float, ...] = (0.3, 0.8)


async def get_json_with_retry(
    url: str,
    *,
    params: Mapping[str, str | float | int] | None = None,
    headers: Mapping[str, str] | None = None,
    timeout: float = 10.0,
) -> dict[str, object]:
    """Perform an async HTTP GET returning JSON, retrying transient failures.

    Retries up to 2 times (with 0.3s and 0.8s backoff) on
    ``httpx.TimeoutException``, ``httpx.ConnectError``, or HTTP 5xx responses.

    Args:
        url: Target URL.
        params: Optional query parameters.
        headers: Optional request headers.
        timeout: Per-attempt request timeout in seconds.

    Returns:
        Parsed JSON response object as a dictionary.

    Raises:
        httpx.HTTPError: When all attempts fail or a non-5xx HTTP error occurs.
        ValueError: When the response body is not a JSON object.
    """
    last_exc: httpx.HTTPError | None = None
    total_attempts = 1 + len(_RETRY_DELAYS)

    async with httpx.AsyncClient(timeout=timeout) as client:
        for attempt in range(total_attempts):
            try:
                response = await client.get(url, params=params, headers=headers)
                response.raise_for_status()
                payload = response.json()
                if not isinstance(payload, dict):
                    raise ValueError("Expected JSON object from upstream service.")
                return payload
            except (httpx.TimeoutException, httpx.ConnectError) as exc:
                last_exc = exc
            except httpx.HTTPStatusError as exc:
                if 500 <= exc.response.status_code < 600:
                    last_exc = exc
                else:
                    raise

            if attempt < len(_RETRY_DELAYS):
                await asyncio.sleep(_RETRY_DELAYS[attempt])

    assert last_exc is not None
    raise last_exc
