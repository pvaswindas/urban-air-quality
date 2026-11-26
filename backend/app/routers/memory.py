"""HTTP router for user profile sync and 7-day exposure check-in memory."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status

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


@router.get("/memory/{user_id}", response_model=MemoryResponse)
async def get_user_memory(
    user_id: str,
    store: Annotated[MemoryStore, Depends(_get_store)],
) -> MemoryResponse:
    """Retrieve synced profile and 7-day exposure summary for a user.

    Args:
        user_id: Anonymous device identifier.
        store: Active MemoryStore dependency.

    Returns:
        MemoryResponse containing profile and 7-day summary.
    """
    valid_id = _require_valid_user_id(user_id)
    return await store.get_memory(valid_id)


@router.put("/memory/{user_id}/profile", response_model=MemoryResponse)
async def put_user_profile(
    user_id: str,
    profile: SyncedProfile,
    store: Annotated[MemoryStore, Depends(_get_store)],
) -> MemoryResponse:
    """Save or update a user's synced profile.

    Args:
        user_id: Anonymous device identifier.
        profile: Profile preferences to persist.
        store: Active MemoryStore dependency.

    Returns:
        Updated MemoryResponse.
    """
    valid_id = _require_valid_user_id(user_id)
    return await store.save_profile(valid_id, profile)


@router.post("/memory/{user_id}/checkin", response_model=MemoryResponse)
async def post_user_checkin(
    user_id: str,
    checkin: CheckInRequest,
    store: Annotated[MemoryStore, Depends(_get_store)],
) -> MemoryResponse:
    """Log or update today's exposure and symptom check-in.

    Args:
        user_id: Anonymous device identifier.
        checkin: Daily exposure and symptom check-in payload.
        store: Active MemoryStore dependency.

    Returns:
        Updated MemoryResponse with refreshed 7-day summary.
    """
    valid_id = _require_valid_user_id(user_id)
    return await store.log_checkin(valid_id, checkin)
