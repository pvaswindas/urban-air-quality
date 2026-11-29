"""HTTP router for Firebase Auth config, rich user setup, and guest migration."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.core.auth import Actor, get_current_actor, require_authenticated_actor
from app.core.config import Settings, get_settings
from app.schemas.account import (
    AccountResponse,
    AuthConfigResponse,
    MigrateGuestRequest,
    SavedPlace,
    SavedPlaceCreate,
    TimelineResponse,
    UserSetup,
)
from app.schemas.assistant import SavedAssistantPlan
from app.services.memory_store import (
    InvalidUserIdError,
    MemoryStore,
    PlaceNotFoundError,
    SavedPlanNotFoundError,
    TooManyPlacesError,
    get_memory_store,
    validate_guest_id,
)
from app.services.timeline import build_place_timeline

router = APIRouter(tags=["account"])


def _get_store(
    settings: Annotated[Settings, Depends(get_settings)],
) -> MemoryStore:
    """FastAPI dependency returning the configured MemoryStore."""
    return get_memory_store(settings)


@router.get("/auth/config", response_model=AuthConfigResponse)
async def get_auth_config(
    settings: Annotated[Settings, Depends(get_settings)],
) -> AuthConfigResponse:
    """Return public Firebase Web SDK configuration for Google Sign-In.

    Args:
        settings: Application settings.

    Returns:
        AuthConfigResponse with enabled=True only when all four fields are set.
    """
    api_key = settings.firebase_web_api_key.strip()
    auth_domain = settings.firebase_auth_domain.strip()
    project_id = settings.firebase_project_id.strip()
    app_id = settings.firebase_app_id.strip()
    contact_email = settings.contact_email.strip()
    enabled = all([api_key, auth_domain, project_id, app_id])
    return AuthConfigResponse(
        enabled=enabled,
        api_key=api_key,
        auth_domain=auth_domain,
        project_id=project_id,
        app_id=app_id,
        contact_email=contact_email,
    )


@router.get("/account/me", response_model=AccountResponse)
async def get_account_me(
    actor: Annotated[Actor, Depends(get_current_actor)],
    store: Annotated[MemoryStore, Depends(_get_store)],
) -> AccountResponse:
    """Return setup and 7-day summary for the authenticated user or guest.

    Args:
        actor: Resolved Firebase user or guest actor.
        store: Active MemoryStore dependency.

    Returns:
        AccountResponse with user_id, auth status, setup, and 7-day summary.
    """
    setup = await store.get_setup(actor.user_id)
    memory = await store.get_memory(actor.user_id)
    return AccountResponse(
        user_id=actor.user_id,
        is_authenticated=actor.is_authenticated,
        setup=setup,
        summary=memory.summary,
    )


@router.put("/account/setup", response_model=AccountResponse)
async def put_account_setup(
    payload: UserSetup,
    actor: Annotated[Actor, Depends(get_current_actor)],
    store: Annotated[MemoryStore, Depends(_get_store)],
) -> AccountResponse:
    """Save or update rich V1 UserSetup for the current actor.

    Args:
        payload: Validated household, gear, lifestyle, and saved places setup.
        actor: Resolved Firebase user or guest actor.
        store: Active MemoryStore dependency.

    Returns:
        Updated AccountResponse.
    """
    saved_setup = await store.save_setup(actor.user_id, payload)
    memory = await store.get_memory(actor.user_id)
    return AccountResponse(
        user_id=actor.user_id,
        is_authenticated=actor.is_authenticated,
        setup=saved_setup,
        summary=memory.summary,
    )


@router.post("/account/migrate-guest", response_model=AccountResponse)
async def post_migrate_guest(
    payload: MigrateGuestRequest,
    actor: Annotated[Actor, Depends(require_authenticated_actor)],
    store: Annotated[MemoryStore, Depends(_get_store)],
) -> AccountResponse:
    """Migrate guest setup and check-ins into the signed-in Google account.

    Args:
        payload: Request containing the raw guest_id.
        actor: Verified Firebase-authenticated actor.
        store: Active MemoryStore dependency.

    Returns:
        Updated AccountResponse for the authenticated user.

    Raises:
        HTTPException: 422 if guest_id fails format validation.
    """
    try:
        valid_guest_id = validate_guest_id(payload.guest_id.strip())
    except InvalidUserIdError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc

    guest_storage_key = f"guest_{valid_guest_id}"
    await store.migrate_guest_data(guest_storage_key, actor.user_id)
    setup = await store.get_setup(actor.user_id)
    memory = await store.get_memory(actor.user_id)
    return AccountResponse(
        user_id=actor.user_id,
        is_authenticated=True,
        setup=setup,
        summary=memory.summary,
    )


@router.get("/account/places", response_model=list[SavedPlace])
async def get_saved_places(
    actor: Annotated[Actor, Depends(get_current_actor)],
    store: Annotated[MemoryStore, Depends(_get_store)],
) -> list[SavedPlace]:
    """Return all saved places for the authenticated user or guest."""
    return await store.list_places(actor.user_id)


@router.post("/account/places", response_model=list[SavedPlace])
async def post_saved_place(
    payload: SavedPlaceCreate,
    actor: Annotated[Actor, Depends(get_current_actor)],
    store: Annotated[MemoryStore, Depends(_get_store)],
) -> list[SavedPlace]:
    """Create a new saved place (max 10) for the current actor."""
    try:
        return await store.create_place(actor.user_id, payload)
    except TooManyPlacesError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc


@router.put("/account/places/{place_id}", response_model=list[SavedPlace])
async def put_saved_place(
    place_id: str,
    payload: SavedPlaceCreate,
    actor: Annotated[Actor, Depends(get_current_actor)],
    store: Annotated[MemoryStore, Depends(_get_store)],
) -> list[SavedPlace]:
    """Update an existing saved place by ID."""
    try:
        return await store.update_place(actor.user_id, place_id, payload)
    except PlaceNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc


@router.delete("/account/places/{place_id}", response_model=list[SavedPlace])
async def delete_saved_place(
    place_id: str,
    actor: Annotated[Actor, Depends(get_current_actor)],
    store: Annotated[MemoryStore, Depends(_get_store)],
) -> list[SavedPlace]:
    """Delete a saved place by ID."""
    try:
        return await store.delete_place(actor.user_id, place_id)
    except PlaceNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc


@router.get("/account/timeline", response_model=TimelineResponse)
async def get_account_timeline(
    actor: Annotated[Actor, Depends(get_current_actor)],
    store: Annotated[MemoryStore, Depends(_get_store)],
    settings: Annotated[Settings, Depends(get_settings)],
    current_lat: Annotated[float | None, Query(ge=-90.0, le=90.0)] = None,
    current_lon: Annotated[float | None, Query(ge=-180.0, le=180.0)] = None,
    current_naqi: Annotated[int | None, Query(ge=0, le=500)] = None,
) -> TimelineResponse:
    """Return multi-place air quality timeline and optional travel alert."""
    saved_places = await store.list_places(actor.user_id)
    return await build_place_timeline(
        saved_places=saved_places,
        openaq_api_key=settings.openaq_api_key,
        current_lat=current_lat,
        current_lon=current_lon,
        current_naqi=current_naqi,
    )


@router.get("/account/saved-plans", response_model=list[SavedAssistantPlan])
async def get_saved_assistant_plans(
    actor: Annotated[Actor, Depends(get_current_actor)],
    store: Annotated[MemoryStore, Depends(_get_store)],
) -> list[SavedAssistantPlan]:
    """Return all saved assistant plan adjustments for the current actor."""
    return await store.get_saved_plans(actor.user_id)


@router.post("/account/saved-plans", response_model=list[SavedAssistantPlan])
async def post_saved_assistant_plan(
    payload: SavedAssistantPlan,
    actor: Annotated[Actor, Depends(get_current_actor)],
    store: Annotated[MemoryStore, Depends(_get_store)],
) -> list[SavedAssistantPlan]:
    """Persist an assistant plan card (max 12) for the current actor."""
    return await store.add_saved_plan(actor.user_id, payload)


@router.delete(
    "/account/saved-plans/{plan_id}",
    response_model=list[SavedAssistantPlan],
)
async def delete_saved_assistant_plan(
    plan_id: str,
    actor: Annotated[Actor, Depends(get_current_actor)],
    store: Annotated[MemoryStore, Depends(_get_store)],
) -> list[SavedAssistantPlan]:
    """Delete a saved assistant plan card by ID."""
    try:
        return await store.delete_saved_plan(actor.user_id, plan_id)
    except SavedPlanNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
