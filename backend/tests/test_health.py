"""Tests for the health check endpoint, error envelopes, and SPA serving."""

from datetime import datetime
from pathlib import Path

from httpx import ASGITransport, AsyncClient

from app.main import app, create_app


async def test_health_endpoint_returns_ok() -> None:
    """Verify GET /api/v1/health returns expected metadata and UTC timestamp."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.get("/api/v1/health")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["service"] == "vayusaathi"
    assert payload["version"] == "0.1.0"
    assert isinstance(payload["environment"], str)
    parsed_ts = datetime.fromisoformat(payload["timestamp"])
    assert parsed_ts.tzinfo is not None


async def test_unknown_api_route_returns_standard_error_envelope() -> None:
    """Verify unknown API routes return a 404 JSON error envelope."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.get("/api/v1/does-not-exist")

    assert response.status_code == 404
    payload = response.json()
    assert "error" in payload
    assert payload["error"]["code"] == "not_found"
    assert isinstance(payload["error"]["message"], str)


async def test_spa_fallback_and_api_404_when_dist_exists(tmp_path: Path) -> None:
    """Verify SPA static serving works while /api/* still returns JSON 404."""
    dist_dir = tmp_path / "dist"
    assets_dir = dist_dir / "assets"
    assets_dir.mkdir(parents=True)
    (dist_dir / "index.html").write_text("<html><body>VayuSaathi</body></html>")
    (assets_dir / "app.js").write_text("console.log('ok');")

    test_app = create_app(frontend_dist_dir=dist_dir)
    transport = ASGITransport(app=test_app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        root_resp = await client.get("/")
        spa_resp = await client.get("/dashboard/overview")
        asset_resp = await client.get("/assets/app.js")
        api_404_resp = await client.get("/api/v1/missing")

    assert root_resp.status_code == 200
    assert "VayuSaathi" in root_resp.text
    assert spa_resp.status_code == 200
    assert "VayuSaathi" in spa_resp.text
    assert asset_resp.status_code == 200
    assert "console.log" in asset_resp.text
    assert api_404_resp.status_code == 404
    assert api_404_resp.json()["error"]["code"] == "not_found"
