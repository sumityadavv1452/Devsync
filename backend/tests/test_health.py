import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app


@pytest.mark.asyncio
async def test_health_endpoint_returns_structured_payload() -> None:
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        response = await client.get("/health")
        assert response.status_code == 200
        payload = response.json()
        assert payload["status"] in {"ok", "degraded"}
        assert payload["app"] == "DevSync API"
        assert "database" in payload["services"]
        assert "redis" in payload["services"]

        v1_response = await client.get("/api/v1/health")
        assert v1_response.status_code == 200
        assert v1_response.json()["app"] == "DevSync API"
