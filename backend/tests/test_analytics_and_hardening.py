from collections.abc import AsyncGenerator
from unittest.mock import AsyncMock, patch

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.deps import get_db
from app.main import app
from app.models import Base
from app.scripts.seed_demo import seed_demo_data


@pytest.fixture
async def db_session() -> AsyncGenerator[AsyncSession, None]:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_factory = async_sessionmaker(
        bind=engine, class_=AsyncSession, expire_on_commit=False
    )
    async with session_factory() as session:
        yield session

    await engine.dispose()


@pytest.fixture
async def client(db_session: AsyncSession) -> AsyncGenerator[AsyncClient, None]:
    async def _override_get_db() -> AsyncGenerator[AsyncSession, None]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://testserver"
    ) as ac:
        yield ac
    app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_seed_demo_team_analytics_and_error_format(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    # Seed demo data and verify idempotency
    await seed_demo_data(db_session)
    await seed_demo_data(db_session)

    # Global validation error format {detail, code}
    bad_login = await client.post("/api/v1/auth/login", json={"email": "not-an-email"})
    assert bad_login.status_code == 422
    assert bad_login.json()["code"] == "VALIDATION_ERROR"
    assert "detail" in bad_login.json()

    # Login as seeded architect
    login_res = await client.post(
        "/api/v1/auth/login",
        json={"email": "alex@devsync.dev", "password": "DemoPassword123!"},
    )
    assert login_res.status_code == 200
    token = login_res.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    teams_res = await client.get("/api/v1/teams", headers=headers)
    assert teams_res.status_code == 200
    team_id = teams_res.json()[0]["id"]

    analytics_res = await client.get(
        f"/api/v1/teams/{team_id}/analytics", headers=headers
    )
    assert analytics_res.status_code == 200
    data = analytics_res.json()
    assert data["open_bugs_count"] >= 2
    assert data["total_prs_reviewed"] == 2
    assert data["avg_ai_security_score"] == 90.5
    assert len(data["daily_activity"]) == 14
    assert len(data["developer_leaderboard"]) == 3
    assert len(data["recent_activity_feed"]) > 0


@pytest.mark.asyncio
async def test_redis_rate_limiter_returns_429_when_exceeded(
    client: AsyncClient,
) -> None:
    from app.core.redis import mark_redis_available, mark_redis_unavailable

    mark_redis_available()
    mock_redis = AsyncMock()
    mock_redis.incr = AsyncMock(return_value=31)
    mock_redis.expire = AsyncMock(return_value=True)

    try:
        with patch("app.core.rate_limit.get_redis_client", return_value=mock_redis):
            res = await client.post(
                "/api/v1/auth/login",
                json={"email": "alex@devsync.dev", "password": "wrong"},
            )
    finally:
        mark_redis_unavailable()
    assert res.status_code == 429
    assert res.json()["code"] == "RATE_LIMIT_EXCEEDED"
    assert res.headers.get("Retry-After") == "60"


@pytest.mark.asyncio
async def test_analytics_redis_cache_and_gzip_compression(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    from app.core.cache import team_analytics_cache_key
    from app.core.redis import mark_redis_available, mark_redis_unavailable

    await seed_demo_data(db_session)

    login_res = await client.post(
        "/api/v1/auth/login",
        json={"email": "alex@devsync.dev", "password": "DemoPassword123!"},
    )
    assert login_res.status_code == 200
    token = login_res.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}", "Accept-Encoding": "gzip"}

    teams_res = await client.get("/api/v1/teams", headers=headers)
    team_id = teams_res.json()[0]["id"]
    projects_res = await client.get(f"/api/v1/teams/{team_id}/projects", headers=headers)
    project_id = projects_res.json()[0]["id"]

    store: dict[str, str] = {}

    class _FakeCacheRedis:
        def __init__(self) -> None:
            self.setex_calls = 0
            self.delete_calls: list[tuple[str, ...]] = []

        async def get(self, key: str) -> str | None:
            return store.get(key)

        async def setex(self, key: str, ttl: int, val: str) -> bool:
            self.setex_calls += 1
            store[key] = val
            return True

        async def delete(self, *keys: str) -> int:
            self.delete_calls.append(keys)
            removed = 0
            for key in keys:
                if key in store:
                    del store[key]
                    removed += 1
            return removed

    fake_redis = _FakeCacheRedis()
    mark_redis_available()
    cache_key = team_analytics_cache_key(team_id)

    try:
        with patch("app.core.cache.get_redis_client", return_value=fake_redis):
            first = await client.get(f"/api/v1/teams/{team_id}/analytics", headers=headers)
            assert first.status_code == 200
            assert first.headers.get("content-encoding") == "gzip"
            initial_bugs = first.json()["open_bugs_count"]
            assert fake_redis.setex_calls == 1
            assert cache_key in store

            # Second request serves directly from Redis cache without re-writing
            second = await client.get(f"/api/v1/teams/{team_id}/analytics", headers=headers)
            assert second.status_code == 200
            assert second.json()["open_bugs_count"] == initial_bugs
            assert fake_redis.setex_calls == 1

            # Creating a BUG task invalidates the team analytics cache
            create_bug = await client.post(
                f"/api/v1/projects/{project_id}/tasks",
                headers=headers,
                json={
                    "title": "Cache invalidation regression bug",
                    "type": "BUG",
                    "status": "TODO",
                    "priority": "HIGH",
                },
            )
            assert create_bug.status_code == 201
            assert cache_key not in store
            assert any(cache_key in keys for keys in fake_redis.delete_calls)

            # Next fetch recomputes and reflects incremented open bug count
            third = await client.get(f"/api/v1/teams/{team_id}/analytics", headers=headers)
            assert third.status_code == 200
            assert third.json()["open_bugs_count"] == initial_bugs + 1
            assert fake_redis.setex_calls == 2
    finally:
        mark_redis_unavailable()
