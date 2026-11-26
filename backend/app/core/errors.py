"""Standard JSON error envelope and FastAPI exception handlers."""

import logging

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger(__name__)

_HTTP_CODE_MAP: dict[int, str] = {
    status.HTTP_400_BAD_REQUEST: "bad_request",
    status.HTTP_401_UNAUTHORIZED: "unauthorized",
    status.HTTP_403_FORBIDDEN: "forbidden",
    status.HTTP_404_NOT_FOUND: "not_found",
    status.HTTP_405_METHOD_NOT_ALLOWED: "method_not_allowed",
    status.HTTP_422_UNPROCESSABLE_CONTENT: "validation_error",
    status.HTTP_429_TOO_MANY_REQUESTS: "rate_limited",
}


class ErrorDetail(BaseModel):
    """Structured error payload inside the API error envelope.

    Attributes:
        code: Machine-readable snake_case error identifier.
        message: Human-readable explanation without internal stack traces.
    """

    code: str
    message: str


class ErrorResponse(BaseModel):
    """Standard API error envelope.

    Attributes:
        error: Error detail object.
    """

    error: ErrorDetail


def _build_error_response(
    status_code: int,
    code: str,
    message: str,
) -> JSONResponse:
    """Create a JSONResponse conforming to the standard error envelope.

    Args:
        status_code: HTTP status code to return.
        code: Machine-readable error code.
        message: User-facing error message.

    Returns:
        A JSONResponse with the serialized ErrorResponse payload.
    """
    payload = ErrorResponse(error=ErrorDetail(code=code, message=message))
    return JSONResponse(status_code=status_code, content=payload.model_dump())


async def http_exception_handler(
    request: Request,
    exc: StarletteHTTPException,
) -> JSONResponse:
    """Handle HTTP exceptions using the standard JSON error envelope.

    Args:
        request: Incoming HTTP request.
        exc: Raised Starlette or FastAPI HTTP exception.

    Returns:
        A JSONResponse containing the formatted error envelope.
    """
    code = _HTTP_CODE_MAP.get(exc.status_code, f"http_{exc.status_code}")
    detail = exc.detail if isinstance(exc.detail, str) else "Request failed."
    logger.warning(
        "HTTP exception on %s %s: status=%s code=%s",
        request.method,
        request.url.path,
        exc.status_code,
        code,
    )
    return _build_error_response(exc.status_code, code, detail)


async def validation_exception_handler(
    request: Request,
    exc: RequestValidationError,
) -> JSONResponse:
    """Handle Pydantic request validation failures.

    Args:
        request: Incoming HTTP request.
        exc: Validation error raised by FastAPI.

    Returns:
        A 422 JSONResponse with a concise validation error message.
    """
    logger.warning(
        "Validation error on %s %s: %s",
        request.method,
        request.url.path,
        exc.errors(),
    )
    return _build_error_response(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "validation_error",
        "Request parameters failed validation. Check your input and try again.",
    )


async def unhandled_exception_handler(
    request: Request,
    exc: Exception,
) -> JSONResponse:
    """Handle unexpected server exceptions without leaking stack traces.

    Args:
        request: Incoming HTTP request.
        exc: Unhandled exception instance.

    Returns:
        A 500 JSONResponse with a safe generic message.
    """
    logger.exception(
        "Unhandled exception on %s %s",
        request.method,
        request.url.path,
        exc_info=exc,
    )
    return _build_error_response(
        status.HTTP_500_INTERNAL_SERVER_ERROR,
        "internal_server_error",
        "An unexpected server error occurred. Please try again later.",
    )


def register_exception_handlers(app: FastAPI) -> None:
    """Register standard JSON exception handlers on the FastAPI application.

    Args:
        app: The FastAPI application instance.
    """
    app.add_exception_handler(
        StarletteHTTPException,
        http_exception_handler,  # type: ignore[arg-type]
    )
    app.add_exception_handler(
        RequestValidationError,
        validation_exception_handler,  # type: ignore[arg-type]
    )
    app.add_exception_handler(Exception, unhandled_exception_handler)
