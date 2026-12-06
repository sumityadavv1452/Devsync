import hashlib
import hmac
import json
from collections.abc import AsyncGenerator
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import AsyncMock, patch
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.deps import get_db
from app.core.security import encrypt_secret
from app.main import app
from app.models import AIReview, Base, Project, User
from app.schemas.ai import AIFinding, AIProgressLLMOutput, AIReviewLLMOutput
from app.schemas.github import GitHubCommitOut
from app.websockets.manager import manager


@pytest.fixture
async def db_session(tmp_path: Path) -> AsyncGenerator[AsyncSession, None]:
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'e2e_test.db'}")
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


def _assert_no_sensitive_user_fields(obj: object) -> None:
    serialized = json.dumps(obj)
    assert "hashed_password" not in serialized
    assert "github_access_token" not in serialized


@pytest.mark.asyncio
async def test_full_end_to_end_devsync_flow(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    # 1. Health endpoint (DB + Redis mocked up)
    with (
        patch(
            "app.api.v1.health.check_database_health",
            new=AsyncMock(return_value=(True, None)),
        ),
        patch(
            "app.api.v1.health.check_redis_health",
            new=AsyncMock(return_value=(True, None)),
        ),
    ):
        health_res = await client.get("/api/v1/health")
        assert health_res.status_code == 200
        assert health_res.json()["status"] == "ok"

    # 2. Register owner, member, and outsider + login + refresh + /auth/me
    owner_reg = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "e2e_owner@devsync.dev",
            "username": "e2e_owner",
            "password": "StrongPassword123!",
        },
    )
    assert owner_reg.status_code == 201
    _assert_no_sensitive_user_fields(owner_reg.json())

    login_res = await client.post(
        "/api/v1/auth/login",
        json={"email": "e2e_owner@devsync.dev", "password": "StrongPassword123!"},
    )
    assert login_res.status_code == 200
    owner_tokens = login_res.json()

    refresh_res = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": owner_tokens["refresh_token"]},
    )
    assert refresh_res.status_code == 200
    owner_access = refresh_res.json()["access_token"]
    owner_headers = {"Authorization": f"Bearer {owner_access}"}

    me_res = await client.get("/api/v1/auth/me", headers=owner_headers)
    assert me_res.status_code == 200
    assert me_res.json()["username"] == "e2e_owner"
    _assert_no_sensitive_user_fields(me_res.json())

    member_reg = (
        await client.post(
            "/api/v1/auth/register",
            json={
                "email": "e2e_member@devsync.dev",
                "username": "e2e_member",
                "password": "StrongPassword123!",
            },
        )
    ).json()
    member_id = member_reg["user"]["id"]
    member_headers = {"Authorization": f"Bearer {member_reg['access_token']}"}

    outsider_reg = (
        await client.post(
            "/api/v1/auth/register",
            json={
                "email": "e2e_outsider@devsync.dev",
                "username": "e2e_outsider",
                "password": "StrongPassword123!",
            },
        )
    ).json()
    outsider_token = outsider_reg["access_token"]
    outsider_headers = {"Authorization": f"Bearer {outsider_token}"}

    # 3. Create Team, invite member, create Project (key="DEV")
    team_res = await client.post(
        "/api/v1/teams", json={"name": "E2E Engineering"}, headers=owner_headers
    )
    assert team_res.status_code == 201
    team_id = team_res.json()["id"]

    invite_res = await client.post(
        f"/api/v1/teams/{team_id}/invite",
        json={"identifier": "e2e_member", "role": "MEMBER"},
        headers=owner_headers,
    )
    assert invite_res.status_code == 201
    _assert_no_sensitive_user_fields(invite_res.json())

    project_res = await client.post(
        f"/api/v1/teams/{team_id}/projects",
        json={"name": "DevSync Core", "key": "DEV"},
        headers=owner_headers,
    )
    assert project_res.status_code == 201
    project_id = project_res.json()["id"]

    # Security isolation: outsider gets 403 on project, tasks, and chat messages
    assert (
        await client.get(f"/api/v1/projects/{project_id}", headers=outsider_headers)
    ).status_code == 403
    assert (
        await client.get(
            f"/api/v1/projects/{project_id}/tasks", headers=outsider_headers
        )
    ).status_code == 403
    assert (
        await client.get(
            f"/api/v1/projects/{project_id}/messages", headers=outsider_headers
        )
    ).status_code == 403

    # 4. Create, filter, move tasks across Kanban statuses, and add comments
    task_res = await client.post(
        f"/api/v1/projects/{project_id}/tasks",
        json={
            "title": "Implement webhook automation",
            "type": "FEATURE",
            "status": "TODO",
            "priority": "HIGH",
            "assignee_id": member_id,
        },
        headers=owner_headers,
    )
    assert task_res.status_code == 201
    task = task_res.json()
    assert task["task_key"] == "DEV-1"
    _assert_no_sensitive_user_fields(task)

    moved_res = await client.patch(
        f"/api/v1/tasks/{task['id']}",
        json={"status": "IN_PROGRESS"},
        headers=member_headers,
    )
    assert moved_res.status_code == 200
    assert moved_res.json()["status"] == "IN_PROGRESS"

    comment_res = await client.post(
        f"/api/v1/tasks/{task['id']}/comments",
        json={"content": "Pushing PR soon"},
        headers=member_headers,
    )
    assert comment_res.status_code == 201
    _assert_no_sensitive_user_fields(comment_res.json())

    # 5. Simulate GitHub Webhook with valid X-Hub-Signature-256 closing DEV-1
    owner_user = (
        await db_session.execute(
            select(User).where(User.email == "e2e_owner@devsync.dev")
        )
    ).scalar_one()
    owner_user.github_access_token = encrypt_secret("gho_e2e_secret")

    project = (
        await db_session.execute(select(Project).where(Project.id == UUID(project_id)))
    ).scalar_one()
    project.github_repo_full_name = "acme/devsync-core"
    await db_session.commit()

    webhook_body = json.dumps(
        {
            "repository": {"full_name": "acme/devsync-core"},
            "commits": [{"message": "feat: complete webhook handler, closes DEV-1"}],
        }
    ).encode("utf-8")
    sig = (
        "sha256="
        + hmac.new(
            project.webhook_secret.encode("utf-8"), webhook_body, hashlib.sha256
        ).hexdigest()
    )
    wh_res = await client.post(
        "/api/v1/webhooks/github",
        content=webhook_body,
        headers={
            "Content-Type": "application/json",
            "X-GitHub-Event": "push",
            "X-Hub-Signature-256": sig,
        },
    )
    assert wh_res.status_code == 200
    assert "DEV-1" in wh_res.json()["updated_tasks"]

    done_task = (
        await client.get(f"/api/v1/tasks/{task['id']}", headers=owner_headers)
    ).json()
    assert done_task["status"] == "DONE"

    # 6. Mock LLM client for PR review + sprint progress report & verify DB persistence
    pr_meta = {
        "number": 99,
        "title": "Add E2E validation",
        "body": "Closes DEV-1",
        "head_sha": "abcdef123456",
        "html_url": "https://github.com/acme/devsync-core/pull/99",
        "state": "open",
        "merged": False,
        "author_login": "e2e_owner",
    }
    mock_review = AIReviewLLMOutput(
        summary="Solid implementation.",
        security_score=95,
        quality_score=92,
        findings=[
            AIFinding(
                severity="INFO",
                category="CLEAN_CODE",
                file_path="app/main.py",
                line_hint="L10",
                issue="Add docstring.",
                suggested_fix="Add module docstring.",
            )
        ],
    )
    mock_progress = AIProgressLLMOutput(
        health_status="ON_TRACK",
        velocity_summary="1 task completed in the last 7 days.",
        bottlenecks=[],
        recommended_actions=["Continue current cadence."],
    )
    with (
        patch(
            "app.services.ai_service.github_service.get_pull_request_details",
            new=AsyncMock(return_value=pr_meta),
        ),
        patch(
            "app.services.ai_service.github_service.get_pr_diff",
            new=AsyncMock(
                return_value="diff --git a/app/main.py b/app/main.py\n+pass\n"
            ),
        ),
        patch(
            "app.services.ai_service.github_service.get_repo_commits",
            new=AsyncMock(
                return_value=[
                    GitHubCommitOut(
                        sha="abcdef123456",
                        short_sha="abcdef1",
                        message="closes DEV-1",
                        author_name="e2e_owner",
                        html_url="https://github.com/acme/devsync-core/commit/abcdef1",
                        committed_at=datetime.now(timezone.utc),
                    )
                ]
            ),
        ),
        patch(
            "app.services.ai_service.ai_service._call_llm_json",
            new=AsyncMock(side_effect=[mock_review, mock_progress]),
        ),
    ):
        ai_review_res = await client.post(
            f"/api/v1/projects/{project_id}/prs/99/ai-review",
            headers=owner_headers,
        )
        assert ai_review_res.status_code == 200
        assert ai_review_res.json()["security_score"] == 95

        persisted_reviews = (
            await db_session.execute(
                select(AIReview).where(AIReview.project_id == UUID(project_id))
            )
        ).scalars().all()
        assert len(persisted_reviews) == 1

        progress_res = await client.post(
            f"/api/v1/projects/{project_id}/ai-progress-report",
            headers=owner_headers,
        )
        assert progress_res.status_code == 200
        assert progress_res.json()["health_status"] == "ON_TRACK"

    # 7. WebSocket auth, outsider rejection, message broadcast, and disconnect cleanup
    async def _override_get_db() -> AsyncGenerator[AsyncSession, None]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    try:
        with TestClient(app) as sync_client:
            # Outsider blocked from WS room
            with pytest.raises(Exception):
                with sync_client.websocket_connect(
                    f"/api/v1/ws/{project_id}?token={outsider_token}"
                ):
                    pass

            with sync_client.websocket_connect(
                f"/api/v1/ws/{project_id}?token={owner_access}"
            ) as ws:
                presence = ws.receive_json()
                assert presence["type"] == "PRESENCE_UPDATE"
                assert len(presence["payload"]["online_users"]) == 1

                ws.send_json(
                    {
                        "type": "CHAT_MESSAGE",
                        "payload": {"content": "E2E smoke check on #DEV-1"},
                    }
                )
                chat_msg = ws.receive_json()
                assert chat_msg["type"] == "CHAT_MESSAGE"
                assert chat_msg["payload"]["message"]["content"] == "E2E smoke check on #DEV-1"
                _assert_no_sensitive_user_fields(chat_msg)

        # After disconnect, presence list for project must be clean/empty
        assert await manager.get_online_users(project_id) == []
    finally:
        app.dependency_overrides.clear()
