"""HTTP router for the grounded conversational assistant."""

from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, status

from app.core.auth import get_current_actor
from app.core.config import Settings, get_settings
from app.schemas.assistant import AssistantChatRequest, AssistantChatResponse
from app.services.air_client import ExternalAirQualityError
from app.services.assistant import run_assistant_chat
from app.services.conditions_service import InvalidLocationError, build_conditions
from app.services.memory_store import MemoryStore, get_memory_store
from app.services.rules import apply_setup_safety_overrides
from app.services.weather_client import ExternalWeatherError, LocationNotFoundError

router = APIRouter(tags=["assistant"])


def _get_store(
    settings: Annotated[Settings, Depends(get_settings)],
) -> MemoryStore:
    """FastAPI dependency returning the active MemoryStore."""
    return get_memory_store(settings)


@router.post("/assistant/chat", response_model=AssistantChatResponse)
async def post_assistant_chat(
    payload: AssistantChatRequest,
    settings: Annotated[Settings, Depends(get_settings)],
    store: Annotated[MemoryStore, Depends(_get_store)],
    authorization: Annotated[str | None, Header()] = None,
    x_guest_id: Annotated[str | None, Header()] = None,
) -> AssistantChatResponse:
    """Answer a plan-change or environmental question grounded in live conditions.

    Args:
        payload: User question, conversation history, and optional location.
        settings: Application settings.
        store: Active MemoryStore dependency.
        authorization: Optional Firebase Bearer token header.
        x_guest_id: Optional anonymous guest identifier header.

    Returns:
        AssistantChatResponse with grounded reply, optional plan card, and chips.

    Raises:
        HTTPException: 404 if city geocoding fails, 422 if no location is
            available, or 502 if upstream weather/air quality fails.
    """
    actor = await get_current_actor(
        settings=settings,
        authorization=authorization,
        x_guest_id=x_guest_id,
    )
    user_setup = await store.get_setup(actor.user_id)

    city = payload.city
    lat = payload.lat
    lon = payload.lon
    if (
        (city is None or not city.strip())
        and (lat is None or lon is None)
        and user_setup is not None
        and user_setup.saved_places
    ):
        home_place = next(
            (p for p in user_setup.saved_places if p.is_default),
            user_setup.saved_places[0],
        )
        lat = home_place.lat
        lon = home_place.lon

    try:
        conditions = await build_conditions(
            city=city,
            lat=lat,
            lon=lon,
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
            detail=(
                "Unable to refresh live air and weather right now. "
                "Please try again in a moment."
            ),
        ) from exc

    if user_setup is not None:
        updated_safety = apply_setup_safety_overrides(
            conditions.safety,
            user_setup,
            conditions.naqi.index,
        )
        conditions = conditions.model_copy(update={"safety": updated_safety})

    return await run_assistant_chat(
        request=payload,
        conditions=conditions,
        setup=user_setup,
        gemini_api_key=settings.gemini_api_key,
        primary_model=settings.gemini_primary_model,
        fallback_model=settings.gemini_fallback_model,
    )
