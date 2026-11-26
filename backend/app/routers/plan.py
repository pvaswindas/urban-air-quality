"""HTTP router for personalized daily safety routine planning."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status

from app.core.config import Settings, get_settings
from app.schemas.memory import SevenDaySummary
from app.schemas.plan import PlanRequest, PlanResponse
from app.services.air_client import ExternalAirQualityError
from app.services.conditions_service import InvalidLocationError, build_conditions
from app.services.memory_store import (
    InvalidUserIdError,
    get_memory_store,
    validate_user_id,
)
from app.services.planner import generate_daily_plan
from app.services.weather_client import ExternalWeatherError, LocationNotFoundError

router = APIRouter(tags=["plan"])


@router.post("/plan", response_model=PlanResponse)
async def create_plan(
    payload: PlanRequest,
    settings: Annotated[Settings, Depends(get_settings)],
) -> PlanResponse:
    """Generate a Gemini-grounded or fallback daily safety routine.

    Args:
        payload: User location, persona, heating, and language preferences.
        settings: Application settings injected via dependency.

    Returns:
        PlanResponse containing live conditions and tailored daily guidance.

    Raises:
        HTTPException: 404 if city cannot be geocoded, 422 if location is invalid,
            or 502 if upstream environmental data services fail.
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

    memory_summary: SevenDaySummary | None = None
    if payload.user_id is not None and payload.user_id.strip():
        try:
            valid_user_id = validate_user_id(payload.user_id.strip())
        except InvalidUserIdError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=str(exc),
            ) from exc
        store = get_memory_store(settings)
        user_memory = await store.get_memory(valid_user_id)
        if user_memory.summary.days_logged > 0:
            memory_summary = user_memory.summary

    return await generate_daily_plan(
        request=payload,
        conditions=conditions,
        gemini_api_key=settings.gemini_api_key,
        primary_model=settings.gemini_primary_model,
        fallback_model=settings.gemini_fallback_model,
        memory_summary=memory_summary,
    )
