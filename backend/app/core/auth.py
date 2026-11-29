"""Firebase Auth token verification and Guest Mode actor dependency."""

import asyncio
import logging
from dataclasses import dataclass
from typing import Annotated

import google.auth.transport.requests
from fastapi import Depends, Header, HTTPException, status
from google.oauth2 import id_token

from app.core.config import Settings, get_settings
from app.services.memory_store import (
    InvalidUserIdError,
    validate_guest_id,
    validate_storage_key,
)

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Actor:
    """Resolved caller identity for authenticated or guest requests.

    Attributes:
        user_id: Canonical storage key (Firebase UID or `guest_<id>`).
        is_authenticated: True when backed by a verified Firebase ID token.
        email: Verified email address (never logged).
        name: Verified display name (never logged).
    """

    user_id: str
    is_authenticated: bool
    email: str | None = None
    name: str | None = None


def _verify_firebase_token(token: str, project_id: str) -> dict[str, object]:
    """Verify a Firebase ID token synchronously without requiring GCP ADC.

    Args:
        token: Raw Firebase JWT ID token.
        project_id: Firebase project ID used as expected token audience.

    Returns:
        Decoded token claims dictionary.
    """
    request_adapter = google.auth.transport.requests.Request()
    decoded = id_token.verify_firebase_token(  # type: ignore[no-untyped-call]
        token,
        request_adapter,
        audience=project_id,
    )
    return dict(decoded)


async def get_current_actor(
    settings: Annotated[Settings, Depends(get_settings)],
    authorization: Annotated[str | None, Header()] = None,
    x_guest_id: Annotated[str | None, Header()] = None,
) -> Actor:
    """Resolve the current Actor from Bearer token or X-Guest-ID header.

    Args:
        settings: Application settings.
        authorization: Optional HTTP Authorization header.
        x_guest_id: Optional anonymous guest identifier header.

    Returns:
        Actor representing either a verified Firebase user or a validated guest.

    Raises:
        HTTPException: 401 on missing/invalid Bearer token or missing credentials;
            422 if X-Guest-ID fails format validation.
    """
    if authorization is not None and authorization.strip():
        parts = authorization.strip().split(" ", 1)
        if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid Authorization header format.",
            )

        project_id = settings.firebase_project_id.strip()
        if not project_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Firebase authentication is not configured.",
            )

        token = parts[1].strip()
        try:
            claims = await asyncio.to_thread(
                _verify_firebase_token,
                token,
                project_id,
            )
        except Exception as exc:
            logger.warning(
                "Firebase ID token verification failed (%s).",
                type(exc).__name__,
            )
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired authentication token.",
            ) from exc

        uid = claims.get("sub") or claims.get("user_id")
        if not isinstance(uid, str) or not uid.strip():
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authentication token missing subject identifier.",
            )
        clean_uid = uid.strip()
        if clean_uid.startswith("guest_"):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid authentication subject identifier.",
            )
        try:
            clean_uid = validate_storage_key(clean_uid)
        except InvalidUserIdError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid authentication subject identifier.",
            ) from exc

        raw_email = claims.get("email")
        email_verified = claims.get("email_verified") is True
        raw_name = claims.get("name")
        return Actor(
            user_id=clean_uid,
            is_authenticated=True,
            email=raw_email if email_verified and isinstance(raw_email, str) else None,
            name=raw_name if isinstance(raw_name, str) else None,
        )

    if x_guest_id is not None and x_guest_id.strip():
        try:
            valid_guest = validate_guest_id(x_guest_id.strip())
        except InvalidUserIdError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=str(exc),
            ) from exc
        return Actor(
            user_id=f"guest_{valid_guest}",
            is_authenticated=False,
        )

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Provide either an Authorization Bearer token or X-Guest-ID header.",
    )


async def require_authenticated_actor(
    actor: Annotated[Actor, Depends(get_current_actor)],
) -> Actor:
    """Require a Firebase-authenticated Actor (rejecting Guest Mode).

    Args:
        actor: Resolved Actor from get_current_actor.

    Returns:
        Authenticated Actor.

    Raises:
        HTTPException: 401 if caller is in Guest Mode.
    """
    if not actor.is_authenticated:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google Sign-In is required for this operation.",
        )
    return actor
