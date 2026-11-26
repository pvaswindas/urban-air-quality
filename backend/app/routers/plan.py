"""HTTP router for personalized daily safety routine planning."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status

from app.core.config import Settings, get_settings
from app.schemas.plan import PlanRequest, PlanResponse
from app.services.air_client import ExternalAirQualityError
from app.services.conditions_service import InvalidLocationError, build_conditions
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

    return await generate_daily_plan(
        request=payload,
        conditions=conditions,
        gemini_api_key=settings.gemini_api_key,
        primary_model=settings.gemini_primary_model,
        fallback_model=settings.gemini_fallback_model,
    )
