"""HTTP router for user profile sync and 7-day exposure check-in memory."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status

from app.core.auth import Actor, get_current_actor
from app.core.config import Settings, get_settings
from app.schemas.memory import CheckInRequest, MemoryResponse, SyncedProfile
from app.services.memory_store import (
    InvalidUserIdError,
    MemoryStore,
    get_memory_store,
    validate_user_id,
)

router = APIRouter(tags=["memory"])


def _get_store(
    settings: Annotated[Settings, Depends(get_settings)],
) -> MemoryStore:
    """FastAPI dependency returning the configured MemoryStore."""
    return get_memory_store(settings)


def _require_valid_user_id(user_id: str) -> str:
    """Validate path user_id or raise HTTP 422."""
    try:
        return validate_user_id(user_id)
    except InvalidUserIdError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc


def _resolve_authorized_storage_key(user_id: str, actor: Actor) -> str:
    """Validate path user_id and verify caller ownership against the resolved Actor."""
    valid_id = _require_valid_user_id(user_id)
    is_owner = valid_id == actor.user_id or (
        not actor.is_authenticated and f"guest_{valid_id}" == actor.user_id
    )
    if not is_owner:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to access this user's memory.",
        )
    return actor.user_id


@router.get("/memory/{user_id}", response_model=MemoryResponse)
async def get_user_memory(
    user_id: str,
    actor: Annotated[Actor, Depends(get_current_actor)],
    store: Annotated[MemoryStore, Depends(_get_store)],
) -> MemoryResponse:
    """Retrieve synced profile and 7-day exposure summary for the current user.

    Args:
        user_id: Path user identifier matching the authenticated actor or guest.
        actor: Resolved Firebase user or guest actor.
        store: Active MemoryStore dependency.

    Returns:
        MemoryResponse containing profile and 7-day summary.
    """
    storage_key = _resolve_authorized_storage_key(user_id, actor)
    return await store.get_memory(storage_key)


@router.put("/memory/{user_id}/profile", response_model=MemoryResponse)
async def put_user_profile(
    user_id: str,
    profile: SyncedProfile,
    actor: Annotated[Actor, Depends(get_current_actor)],
    store: Annotated[MemoryStore, Depends(_get_store)],
) -> MemoryResponse:
    """Save or update the current user's synced profile.

    Args:
        user_id: Path user identifier matching the authenticated actor or guest.
        profile: Profile preferences to persist.
        actor: Resolved Firebase user or guest actor.
        store: Active MemoryStore dependency.

    Returns:
        Updated MemoryResponse.
    """
    storage_key = _resolve_authorized_storage_key(user_id, actor)
    return await store.save_profile(storage_key, profile)


@router.post("/memory/{user_id}/checkin", response_model=MemoryResponse)
async def post_user_checkin(
    user_id: str,
    checkin: CheckInRequest,
    actor: Annotated[Actor, Depends(get_current_actor)],
    store: Annotated[MemoryStore, Depends(_get_store)],
) -> MemoryResponse:
    """Log or update today's exposure and symptom check-in for the current user.

    Args:
        user_id: Path user identifier matching the authenticated actor or guest.
        checkin: Daily exposure and symptom check-in payload.
        actor: Resolved Firebase user or guest actor.
        store: Active MemoryStore dependency.

    Returns:
        Updated MemoryResponse with refreshed 7-day summary.
    """
    storage_key = _resolve_authorized_storage_key(user_id, actor)
    return await store.log_checkin(storage_key, checkin)
