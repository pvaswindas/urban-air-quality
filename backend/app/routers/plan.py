"""HTTP router for personalized daily safety routine planning."""

from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, status

from app.core.auth import get_current_actor
from app.core.config import Settings, get_settings
from app.schemas.account import UserSetup
from app.schemas.memory import SevenDaySummary
from app.schemas.plan import PlanRequest, PlanResponse
from app.services.air_client import ExternalAirQualityError
from app.services.conditions_service import InvalidLocationError, build_conditions
from app.services.memory_store import (
    InvalidUserIdError,
    get_memory_store,
    validate_storage_key,
)
from app.services.planner import generate_daily_plan
from app.services.rules import apply_setup_safety_overrides
from app.services.weather_client import ExternalWeatherError, LocationNotFoundError

router = APIRouter(tags=["plan"])


@router.post("/plan", response_model=PlanResponse)
async def create_plan(
    payload: PlanRequest,
    settings: Annotated[Settings, Depends(get_settings)],
    authorization: Annotated[str | None, Header()] = None,
    x_guest_id: Annotated[str | None, Header()] = None,
) -> PlanResponse:
    """Generate a Gemini-grounded or fallback daily safety routine.

    Args:
        payload: User location, persona, heating, and language preferences.
        settings: Application settings injected via dependency.
        authorization: Optional Firebase Bearer token header.
        x_guest_id: Optional anonymous guest identifier header.

    Returns:
        PlanResponse containing live conditions, household alerts, and tailored
        daily guidance.

    Raises:
        HTTPException: 401 if Bearer token is invalid, 404 if city cannot be
            geocoded, 422 if location or user_id is invalid, or 502 if upstream
            environmental data services fail.
    """
    try:
        conditions = await build_conditions(
            city=payload.city,
            lat=payload.lat,
            lon=payload.lon,
            openaq_api_key=settings.openaq_api_key,
        )
    except LocationNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except InvalidLocationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc
    except (ExternalAirQualityError, ExternalWeatherError) as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc

    actor_key: str | None = None
    if (authorization and authorization.strip()) or (x_guest_id and x_guest_id.strip()):
        actor = await get_current_actor(
            settings=settings,
            authorization=authorization,
            x_guest_id=x_guest_id,
        )
        actor_key = actor.user_id
    elif payload.user_id is not None and payload.user_id.strip():
        try:
            actor_key = validate_storage_key(payload.user_id.strip())
        except InvalidUserIdError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=str(exc),
            ) from exc

    memory_summary: SevenDaySummary | None = None
    user_setup: UserSetup | None = None
    if actor_key is not None:
        store = get_memory_store(settings)
        user_memory = await store.get_memory(actor_key)
        if user_memory.summary.days_logged > 0:
            memory_summary = user_memory.summary
        user_setup = await store.get_setup(actor_key)

    if user_setup is not None:
        updated_safety = apply_setup_safety_overrides(
            conditions.safety,
            user_setup,
            conditions.naqi.index,
        )
        conditions = conditions.model_copy(update={"safety": updated_safety})

    return await generate_daily_plan(
        request=payload,
        conditions=conditions,
        gemini_api_key=settings.gemini_api_key,
        primary_model=settings.gemini_primary_model,
        fallback_model=settings.gemini_fallback_model,
        memory_summary=memory_summary,
        setup=user_setup,
    )
