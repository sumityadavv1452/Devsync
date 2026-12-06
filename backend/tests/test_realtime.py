from collections.abc import AsyncGenerator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.deps import get_db
from app.main import app
from app.models import Base


@pytest.fixture
async def db_session(tmp_path: Path) -> AsyncGenerator[AsyncSession, None]:
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'realtime_test.db'}")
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
async def test_websocket_chat_presence_notifications_and_task_broadcasts(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    owner_reg = (
        await client.post(
            "/api/v1/auth/register",
            json={
                "email": "rt_owner@devsync.dev",
                "username": "rt_owner",
                "password": "StrongPassword123!",
            },
        )
    ).json()
    member_reg = (
        await client.post(
            "/api/v1/auth/register",
            json={
                "email": "rt_member@devsync.dev",
                "username": "rt_member",
                "password": "StrongPassword123!",
            },
        )
    ).json()

    owner_token = owner_reg["access_token"]
    member_token = member_reg["access_token"]
    member_id = member_reg["user"]["id"]

    owner_headers = {"Authorization": f"Bearer {owner_token}"}
    member_headers = {"Authorization": f"Bearer {member_token}"}

    team_id = (
        await client.post(
            "/api/v1/teams", json={"name": "Realtime Team"}, headers=owner_headers
        )
    ).json()["id"]
    await client.post(
        f"/api/v1/teams/{team_id}/invite",
        json={"identifier": "rt_member", "role": "MEMBER"},
        headers=owner_headers,
    )
    project_id = (
        await client.post(
            f"/api/v1/teams/{team_id}/projects",
            json={"name": "Realtime App", "key": "RT"},
            headers=owner_headers,
        )
    ).json()["id"]

    # Create task assigned to rt_member -> triggers persisted notification
    task_res = await client.post(
        f"/api/v1/projects/{project_id}/tasks",
        json={"title": "Sync Kanban card", "assignee_id": member_id},
        headers=owner_headers,
    )
    assert task_res.status_code == 201

    notif_res = await client.get("/api/v1/notifications", headers=member_headers)
    assert notif_res.status_code == 200
    assert notif_res.json()["unread_count"] == 1
    assert notif_res.json()["items"][0]["event_type"] == "TASK_ASSIGNED"

    # WebSocket chat & presence using Starlette TestClient with overridden get_db
    async def _override_get_db() -> AsyncGenerator[AsyncSession, None]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    try:
        with TestClient(app) as sync_client:
            # Unauthorized WS token rejected
            with pytest.raises(Exception):
                with sync_client.websocket_connect(
                    f"/api/v1/ws/{project_id}?token=bad_token"
                ):
                    pass

            with sync_client.websocket_connect(
                f"/api/v1/ws/{project_id}?token={owner_token}"
            ) as ws_owner:
                presence_evt = ws_owner.receive_json()
                assert presence_evt["type"] == "PRESENCE_UPDATE"
                assert len(presence_evt["payload"]["online_users"]) == 1

                ws_owner.send_json(
                    {
                        "type": "TYPING_INDICATOR",
                        "payload": {"is_typing": True},
                    }
                )
                typing_evt = ws_owner.receive_json()
                assert typing_evt["type"] == "TYPING_INDICATOR"
                assert typing_evt["payload"]["username"] == "rt_owner"

                ws_owner.send_json(
                    {
                        "type": "CHAT_MESSAGE",
                        "payload": {"content": "Hey @rt_member check #RT-1"},
                    }
                )
                chat_evt = ws_owner.receive_json()
                assert chat_evt["type"] == "CHAT_MESSAGE"
                assert chat_evt["payload"]["message"]["content"] == "Hey @rt_member check #RT-1"

                mention_notif_evt = ws_owner.receive_json()
                assert mention_notif_evt["type"] == "NOTIFICATION"
                assert mention_notif_evt["payload"]["target_user_id"] == member_id
    finally:
        app.dependency_overrides.clear()

    # Re-apply override for async client checks
    app.dependency_overrides[get_db] = _override_get_db
    try:
        msgs_res = await client.get(
            f"/api/v1/projects/{project_id}/messages?limit=50",
            headers=member_headers,
        )
        assert msgs_res.status_code == 200
        assert len(msgs_res.json()["items"]) == 1
        assert msgs_res.json()["items"][0]["content"] == "Hey @rt_member check #RT-1"

        notif_after = await client.get("/api/v1/notifications", headers=member_headers)
        assert notif_after.status_code == 200
        assert notif_after.json()["unread_count"] == 2

        read_all = await client.patch(
            "/api/v1/notifications/read-all", headers=member_headers
        )
        assert read_all.status_code == 200
        assert read_all.json()["unread_count"] == 0
    finally:
        app.dependency_overrides.clear()
