"""FastAPI application entrypoint for VayuSaathi."""

import logging
from pathlib import Path

from fastapi import FastAPI, HTTPException, status
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.core.config import REPO_ROOT, get_settings
from app.core.errors import register_exception_handlers
from app.core.middleware import register_middlewares
from app.routers import (
    account,
    assistant,
    conditions,
    health,
    location,
    memory,
    plan,
    verdict,
)
from app.routers import map as map_router
from app.schemas.health import HealthzResponse

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)


def _mount_frontend(app: FastAPI, dist_dir: Path) -> None:
    """Serve built frontend assets and SPA fallback when dist_dir exists.

    Args:
        app: The FastAPI application instance.
        dist_dir: Path to the compiled Vite frontend distribution directory.
    """
    if not dist_dir.is_dir():
        return

    resolved_dist = dist_dir.resolve()
    assets_dir = resolved_dist / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    index_file = resolved_dist / "index.html"

    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa(full_path: str) -> FileResponse:
        """Serve static frontend files or fall back to index.html for SPA routes.

        Args:
            full_path: Requested relative URL path.

        Returns:
            FileResponse for the matched static file or index.html.

        Raises:
            HTTPException: If an unknown API route or missing index.html is requested.
        """
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="API endpoint not found.",
            )

        if full_path:
            candidate = (resolved_dist / full_path).resolve()
            if candidate.is_relative_to(resolved_dist) and candidate.is_file():
                return FileResponse(candidate)

        if index_file.is_file():
            return FileResponse(index_file)

        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Frontend entry point not found.",
        )


def create_app(frontend_dist_dir: Path | None = None) -> FastAPI:
    """Construct and configure the FastAPI application.

    Args:
        frontend_dist_dir: Optional override for the frontend build directory.

    Returns:
        A configured FastAPI instance.
    """
    settings = get_settings()
    application = FastAPI(
        title="VayuSaathi API",
        version=settings.app_version,
        description="Urban air quality and winter health assistant backend.",
    )
    register_exception_handlers(application)
    register_middlewares(application)
    application.add_api_route(
        "/health",
        health.get_healthz,
        methods=["GET"],
        response_model=HealthzResponse,
        tags=["health"],
    )
    application.include_router(health.router, prefix="/api/v1")
    application.include_router(conditions.router, prefix="/api/v1")
    application.include_router(plan.router, prefix="/api/v1")
    application.include_router(memory.router, prefix="/api/v1")
    application.include_router(account.router, prefix="/api/v1")
    application.include_router(location.router, prefix="/api/v1")
    application.include_router(map_router.router, prefix="/api/v1")
    application.include_router(verdict.router, prefix="/api/v1")
    application.include_router(assistant.router, prefix="/api/v1")

    dist_dir = (
        frontend_dist_dir
        if frontend_dist_dir is not None
        else REPO_ROOT / "frontend" / "dist"
    )
    _mount_frontend(application, dist_dir)
    return application


app = create_app()
