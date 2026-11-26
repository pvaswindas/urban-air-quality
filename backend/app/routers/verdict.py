"""HTTP router for instant deterministic Quick Verdicts."""

from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, status

from app.core.auth import get_current_actor
from app.core.config import Settings, get_settings
from app.schemas.account import UserSetup
from app.schemas.verdict import VerdictRequest, VerdictResponse
from app.services.air_client import ExternalAirQualityError
from app.services.conditions_service import InvalidLocationError, build_conditions
from app.services.memory_store import get_memory_store
from app.services.verdict import evaluate_quick_verdict
from app.services.weather_client import ExternalWeatherError, LocationNotFoundError

router = APIRouter(tags=["verdict"])


@router.post("/verdict", response_model=VerdictResponse)
async def post_verdict(
    payload: VerdictRequest,
    settings: Annotated[Settings, Depends(get_settings)],
    authorization: Annotated[str | None, Header()] = None,
    x_guest_id: Annotated[str | None, Header()] = None,
) -> VerdictResponse:
    """Return an instant deterministic activity verdict without calling Gemini.

    Args:
        payload: Activity key and target city or coordinates.
        settings: Application settings injected via dependency.
        authorization: Optional Firebase Bearer token header.
        x_guest_id: Optional anonymous guest identifier header.

    Returns:
        VerdictResponse tailored to live conditions and saved UserSetup.

    Raises:
        HTTPException: 404 if city geocoding fails, 422 if location is invalid,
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

    user_setup: UserSetup | None = None
    if (authorization and authorization.strip()) or (x_guest_id and x_guest_id.strip()):
        actor = await get_current_actor(
            settings=settings,
            authorization=authorization,
            x_guest_id=x_guest_id,
        )
        store = get_memory_store(settings)
        user_setup = await store.get_setup(actor.user_id)

    return evaluate_quick_verdict(
        activity=payload.activity,
        conditions=conditions,
        setup=user_setup,
    )
