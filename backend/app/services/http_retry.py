"""Shared async HTTP GET helper with short retry backoff for transient errors."""

import asyncio
import json
from collections.abc import Mapping

import httpx

_RETRY_DELAYS: tuple[float, ...] = (0.3, 0.8)
MAX_RESPONSE_BYTES = 1_048_576  # 1 MiB


async def read_bounded_json(
    client: httpx.AsyncClient,
    url: str,
    *,
    params: Mapping[str, str | float | int] | None = None,
    headers: Mapping[str, str] | None = None,
    max_bytes: int = MAX_RESPONSE_BYTES,
) -> dict[str, object]:
    """Stream an HTTP GET response up to ``max_bytes`` and parse a JSON object.

    Args:
        client: Active ``httpx.AsyncClient`` instance.
        url: Target URL.
        params: Optional query parameters.
        headers: Optional request headers.
        max_bytes: Maximum allowed response body size in bytes.

    Returns:
        Parsed JSON object dictionary.

    Raises:
        httpx.HTTPError: On transport errors or non-2xx HTTP status codes.
        ValueError: When the body exceeds ``max_bytes`` or is not a JSON object.
    """
    async with client.stream("GET", url, params=params, headers=headers) as response:
        response.raise_for_status()
        content_length = response.headers.get("content-length")
        if content_length is not None:
            try:
                parsed_len = int(content_length)
            except ValueError:
                parsed_len = -1
            if parsed_len > max_bytes:
                raise ValueError("Upstream response exceeds maximum allowed size.")

        chunks: list[bytes] = []
        total_bytes = 0
        async for chunk in response.aiter_bytes():
            total_bytes += len(chunk)
            if total_bytes > max_bytes:
                raise ValueError("Upstream response exceeds maximum allowed size.")
            chunks.append(chunk)

    payload = json.loads(b"".join(chunks))
    if not isinstance(payload, dict):
        raise ValueError("Expected JSON object from upstream service.")
    return payload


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
        ValueError: When the response body exceeds 1 MiB or is not a JSON object.
    """
    last_exc: httpx.HTTPError | None = None
    total_attempts = 1 + len(_RETRY_DELAYS)

    async with httpx.AsyncClient(timeout=timeout) as client:
        for attempt in range(total_attempts):
            try:
                return await read_bounded_json(
                    client,
                    url,
                    params=params,
                    headers=headers,
                )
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
