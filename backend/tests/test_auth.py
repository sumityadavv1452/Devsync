from collections.abc import AsyncGenerator
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.deps import get_db
from app.core.config import settings
from app.core.security import decrypt_secret
from app.main import app
from app.models import Base, User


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
async def test_register_login_refresh_and_me_flow(client: AsyncClient) -> None:
    register_res = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "Dev@Example.com",
            "username": "dev_user",
            "password": "StrongPassword123!",
        },
    )
    assert register_res.status_code == 201
    reg_data = register_res.json()
    assert reg_data["token_type"] == "bearer"
    assert reg_data["user"]["email"] == "dev@example.com"
    assert reg_data["user"]["username"] == "dev_user"
    assert "hashed_password" not in reg_data["user"]
    assert "github_access_token" not in reg_data["user"]

    # Duplicate email returns 409
    dup_res = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "dev@example.com",
            "username": "other_user",
            "password": "StrongPassword123!",
        },
    )
    assert dup_res.status_code == 409

    # Login
    login_res = await client.post(
        "/api/v1/auth/login",
        json={"email": "dev@example.com", "password": "StrongPassword123!"},
    )
    assert login_res.status_code == 200
    login_data = login_res.json()

    # Access /me with access token
    me_res = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {login_data['access_token']}"},
    )
    assert me_res.status_code == 200
    assert me_res.json()["username"] == "dev_user"

    # Refresh token flow
    refresh_res = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": login_data["refresh_token"]},
    )
    assert refresh_res.status_code == 200
    refreshed = refresh_res.json()
    assert refreshed["access_token"]
    assert refreshed["refresh_token"]

    # Reject refresh token used on Bearer endpoint
    bad_me = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {refreshed['refresh_token']}"},
    )
    assert bad_me.status_code == 401


@pytest.mark.asyncio
async def test_github_oauth_login_and_callback_upserts_user(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "GITHUB_CLIENT_ID", "test-client-id")
    monkeypatch.setattr(settings, "GITHUB_CLIENT_SECRET", "test-client-secret")

    login_redirect = await client.get(
        "/api/v1/auth/github/login", follow_redirects=False
    )
    assert login_redirect.status_code == 302
    location = login_redirect.headers["location"]
    assert "https://github.com/login/oauth/authorize" in location
    assert "client_id=test-client-id" in location

    # Extract state from redirect location
    from urllib.parse import parse_qs, urlparse

    state = parse_qs(urlparse(location).query)["state"][0]

    token_response = MagicMock()
    token_response.status_code = 200
    token_response.json.return_value = {"access_token": "gho_super_secret_token"}

    profile_response = MagicMock()
    profile_response.status_code = 200
    profile_response.json.return_value = {
        "id": 987654321,
        "login": "octocat",
        "email": "octocat@github.com",
        "avatar_url": "https://avatars.githubusercontent.com/u/583231?v=4",
    }

    mock_http = AsyncMock()
    mock_http.post.return_value = token_response
    mock_http.get.return_value = profile_response

    with patch("app.api.v1.auth.httpx.AsyncClient") as async_client_cls:
        async_client_cls.return_value.__aenter__.return_value = mock_http
        callback_res = await client.get(
            f"/api/v1/auth/github/callback?code=sample_code&state={state}",
            follow_redirects=False,
        )

    assert callback_res.status_code == 302
    cb_location = callback_res.headers["location"]
    assert cb_location.startswith("http://localhost:3000/auth/callback?token=")
    cb_query = parse_qs(urlparse(cb_location).query)
    access_token = cb_query["token"][0]

    # Verify /me works and never leaks raw github_access_token
    me_res = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert me_res.status_code == 200
    me_data = me_res.json()
    assert me_data["username"] == "octocat"
    assert me_data["has_github_connected"] is True
    assert "github_access_token" not in me_data

    # Verify stored token is encrypted in database
    from sqlalchemy import select

    user = (
        await db_session.execute(select(User).where(User.github_id == 987654321))
    ).scalar_one()
    assert user.github_access_token is not None
    assert user.github_access_token != "gho_super_secret_token"
    assert decrypt_secret(user.github_access_token) == "gho_super_secret_token"
