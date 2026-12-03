"""HTTP middleware for request IDs, Cloud Logging JSON logs, security, and limits."""

import json
import logging
import time
import uuid
from collections.abc import Awaitable, Callable

from fastapi import FastAPI, Request, Response, status
from fastapi.responses import JSONResponse

from app.core.config import Settings, get_settings
from app.core.errors import ErrorDetail, ErrorResponse
from app.core.rate_limit import check_rate_limit, extract_client_ip

logger = logging.getLogger("vayusaathi.access")

_CSP_POLICY = (
    "default-src 'self'; "
    # Hash allows only the blocking zero-flash theme bootstrap script in index.html.
    "script-src 'self' 'sha256-/bV3fGIACz3SfYTedwzgnCuVM1eUWRRtiDTjx6tFRDc=' "
    "https://apis.google.com https://*.firebaseapp.com; "
    "worker-src 'self' blob:; "
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
    "font-src 'self' https://fonts.gstatic.com data:; "
    "img-src 'self' https://lh3.googleusercontent.com https://www.google.com "
    "https://tile.openstreetmap.org https://tiles.openfreemap.org "
    "https://assets.openfreemap.com data: blob:; "
    "connect-src 'self' https://*.googleapis.com https://*.firebaseapp.com "
    "https://apis.google.com https://accounts.google.com https://www.google.com "
    "https://tiles.openfreemap.org https://assets.openfreemap.com "
    "https://tile.openstreetmap.org; "
    "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com; "
    "frame-ancestors 'none'; "
    "object-src 'none'; "
    "base-uri 'self'"
)

_SECURITY_HEADERS: dict[str, str] = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "Content-Security-Policy": _CSP_POLICY,
}


def _resolve_request_id(request: Request) -> str:
    """Propagate a safe incoming X-Request-ID or generate a new UUID4 hex."""
    raw = request.headers.get("x-request-id", "").strip()
    if raw and len(raw) <= 128 and raw.isascii() and raw.isprintable():
        return raw
    return uuid.uuid4().hex


def _resolve_rate_limit_bucket(
    path: str,
    settings: Settings,
) -> tuple[str, int] | None:
    """Map an API path to its rate-limit bucket and per-minute threshold."""
    if path == "/api/v1/assistant/chat":
        return "assistant", settings.rate_limit_assistant_per_min
    if path == "/api/v1/plan":
        return "plan", settings.rate_limit_plan_per_min
    if (
        path == "/api/v1/conditions"
        or path == "/api/v1/verdict"
        or path == "/api/v1/auth/config"
        or path.startswith("/api/v1/memory")
        or path.startswith("/api/v1/account")
        or path.startswith("/api/v1/locations")
        or path.startswith("/api/v1/map")
    ):
        return "default", settings.rate_limit_default_per_min
    return None


def _log_api_request(
    *,
    request_id: str,
    method: str,
    path: str,
    status_code: int,
    latency_ms: float,
) -> None:
    """Emit a single compact JSON log line formatted for Google Cloud Logging."""
    severity = (
        "ERROR" if status_code >= 500 else "WARNING" if status_code >= 400 else "INFO"
    )
    payload = {
        "severity": severity,
        "request_id": request_id,
        "method": method,
        "path": path,
        "status_code": status_code,
        "latency_ms": round(latency_ms, 2),
    }
    logger.info(json.dumps(payload, separators=(",", ":")))


def register_middlewares(app: FastAPI) -> None:
    """Register request-ID, security header, logging, and rate-limit middleware.

    Args:
        app: The FastAPI application instance.
    """

    @app.middleware("http")
    async def hardening_middleware(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        start = time.monotonic()
        request_id = _resolve_request_id(request)
        path = request.url.path

        settings_provider = app.dependency_overrides.get(get_settings, get_settings)
        settings = settings_provider()

        response: Response | None = None
        if settings.rate_limit_enabled:
            bucket_info = _resolve_rate_limit_bucket(path, settings)
            if bucket_info is not None:
                bucket_name, limit = bucket_info
                client_ip = extract_client_ip(request)
                rate_key = client_ip
                if bucket_name == "assistant":
                    guest_id = request.headers.get("x-guest-id", "").strip()
                    if guest_id:
                        rate_key = f"{client_ip}:{guest_id[:64]}"
                allowed, retry_after = check_rate_limit(
                    client_ip=rate_key,
                    bucket=bucket_name,
                    limit=limit,
                )
                if not allowed:
                    err_payload = ErrorResponse(
                        error=ErrorDetail(
                            code="rate_limited",
                            message=(
                                "Too many requests. Please wait a moment "
                                "before trying again."
                            ),
                        )
                    )
                    response = JSONResponse(
                        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                        content=err_payload.model_dump(),
                        headers={"Retry-After": str(retry_after)},
                    )

        if response is None:
            response = await call_next(request)

        response.headers["X-Request-ID"] = request_id
        for header_name, header_val in _SECURITY_HEADERS.items():
            response.headers[header_name] = header_val
        if path.startswith("/api/v1/account") or path.startswith("/api/v1/memory"):
            response.headers["Cache-Control"] = "no-store"

        if path.startswith("/api/"):
            elapsed_ms = (time.monotonic() - start) * 1000.0
            _log_api_request(
                request_id=request_id,
                method=request.method,
                path=path,
                status_code=response.status_code,
                latency_ms=elapsed_ms,
            )

        return response
