import hashlib
import hmac
import json
from collections.abc import AsyncGenerator
from unittest.mock import AsyncMock, patch

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.deps import get_db
from app.core.security import encrypt_secret
from app.main import app
from app.models import Base, Project, User
from app.schemas.github import GitHubCommitOut, GitHubPullOut, GitHubRepoOut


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


def _sign_payload(secret: str, body: bytes) -> str:
    return "sha256=" + hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()


@pytest.mark.asyncio
async def test_github_repos_link_activity_and_webhooks(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    # 1. Register user (no GitHub token yet -> /github/repos returns 401)
    reg_res = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "gh@devsync.dev",
            "username": "gh_dev",
            "password": "StrongPassword123!",
        },
    )
    assert reg_res.status_code == 201
    token = reg_res.json()["access_token"]
    user_id = reg_res.json()["user"]["id"]
    headers = {"Authorization": f"Bearer {token}"}

    no_gh = await client.get("/api/v1/github/repos", headers=headers)
    assert no_gh.status_code == 401

    # Attach encrypted GitHub token to user
    from uuid import UUID
    from sqlalchemy import select

    user = (
        await db_session.execute(select(User).where(User.id == UUID(user_id)))
    ).scalar_one()
    user.github_access_token = encrypt_secret("gho_test_token")
    await db_session.commit()

    # 2. Create team, project, and tasks DEV-1 & DEV-2
    team_res = await client.post(
        "/api/v1/teams", json={"name": "Sync Team"}, headers=headers
    )
    team_id = team_res.json()["id"]
    proj_res = await client.post(
        f"/api/v1/teams/{team_id}/projects",
        json={"name": "Sync Core", "key": "DEV"},
        headers=headers,
    )
    project_id = proj_res.json()["id"]

    t1 = (
        await client.post(
            f"/api/v1/projects/{project_id}/tasks",
            json={"title": "Implement OAuth", "status": "TODO"},
            headers=headers,
        )
    ).json()
    t2 = (
        await client.post(
            f"/api/v1/projects/{project_id}/tasks",
            json={"title": "Fix webhook parser", "type": "BUG", "status": "TODO"},
            headers=headers,
        )
    ).json()

    # 3. List repos and link repo
    mock_repos = [
        GitHubRepoOut(
            full_name="acme/devsync",
            name="devsync",
            private=True,
            default_branch="main",
            html_url="https://github.com/acme/devsync",
        )
    ]
    with patch(
        "app.api.v1.github.github_service.list_user_repos",
        new=AsyncMock(return_value=mock_repos),
    ):
        repos_res = await client.get("/api/v1/github/repos", headers=headers)
        assert repos_res.status_code == 200
        assert repos_res.json()[0]["full_name"] == "acme/devsync"

    with patch(
        "app.api.v1.github.github_service.create_repo_webhook",
        new=AsyncMock(return_value=(12345, None)),
    ):
        link_res = await client.post(
            f"/api/v1/projects/{project_id}/link-repo",
            json={"repo_full_name": "acme/devsync"},
            headers=headers,
        )
        assert link_res.status_code == 200
        link_data = link_res.json()
        assert link_data["webhook_registered"] is True
        assert link_data["webhook_id"] == 12345

    # 4. Activity endpoint
    mock_commits = [
        GitHubCommitOut(
            sha="abc1234567890",
            short_sha="abc1234",
            message="feat: wire up DEV-1",
            author_name="gh_dev",
            html_url="https://github.com/acme/devsync/commit/abc1234",
            linked_task_keys=["DEV-1"],
        )
    ]
    mock_pulls = [
        GitHubPullOut(
            number=7,
            title="Fix DEV-2 webhook verification",
            state="open",
            merged=False,
            author_login="gh_dev",
            head_ref="fix/DEV-2",
            base_ref="main",
            html_url="https://github.com/acme/devsync/pull/7",
            diff_url="https://github.com/acme/devsync/pull/7.diff",
            created_at="2026-11-30T10:00:00Z",
            updated_at="2026-11-30T10:05:00Z",
            linked_task_keys=["DEV-2"],
        )
    ]
    with (
        patch(
            "app.api.v1.github.github_service.get_repo_commits",
            new=AsyncMock(return_value=mock_commits),
        ),
        patch(
            "app.api.v1.github.github_service.get_repo_pulls",
            new=AsyncMock(return_value=mock_pulls),
        ),
    ):
        act_res = await client.get(
            f"/api/v1/projects/{project_id}/github/activity", headers=headers
        )
        assert act_res.status_code == 200
        act_data = act_res.json()
        assert "DEV-1" in act_data["matched_tasks"]
        assert "DEV-2" in act_data["matched_tasks"]

    # 5. Webhook verification & task automation
    project = (
        await db_session.execute(select(Project).where(Project.id == UUID(project_id)))
    ).scalar_one()

    pr_open_payload = json.dumps(
        {
            "action": "opened",
            "repository": {"full_name": "acme/devsync"},
            "pull_request": {
                "title": "WIP DEV-1",
                "body": "Links DEV-1",
                "html_url": "https://github.com/acme/devsync/pull/10",
                "merged": False,
                "head": {"ref": "feat/DEV-1"},
            },
        }
    ).encode("utf-8")

    # Invalid signature -> 401
    bad_sig_res = await client.post(
        "/api/v1/webhooks/github",
        content=pr_open_payload,
        headers={
            "Content-Type": "application/json",
            "X-GitHub-Event": "pull_request",
            "X-Hub-Signature-256": "sha256=deadbeef",
        },
    )
    assert bad_sig_res.status_code == 401

    # Valid PR opened -> DEV-1 moves to IN_REVIEW & attaches linked_pr_url
    good_pr_res = await client.post(
        "/api/v1/webhooks/github",
        content=pr_open_payload,
        headers={
            "Content-Type": "application/json",
            "X-GitHub-Event": "pull_request",
            "X-Hub-Signature-256": _sign_payload(project.webhook_secret, pr_open_payload),
        },
    )
    assert good_pr_res.status_code == 200
    assert "DEV-1" in good_pr_res.json()["updated_tasks"]

    t1_updated = (await client.get(f"/api/v1/tasks/{t1['id']}", headers=headers)).json()
    assert t1_updated["status"] == "IN_REVIEW"
    assert t1_updated["linked_pr_url"] == "https://github.com/acme/devsync/pull/10"

    # Push commit with "closes DEV-2" -> DEV-2 moves to DONE
    push_payload = json.dumps(
        {
            "repository": {"full_name": "acme/devsync"},
            "commits": [{"message": "fix: handle hmac edge case, closes DEV-2"}],
        }
    ).encode("utf-8")
    push_res = await client.post(
        "/api/v1/webhooks/github",
        content=push_payload,
        headers={
            "Content-Type": "application/json",
            "X-GitHub-Event": "push",
            "X-Hub-Signature-256": _sign_payload(project.webhook_secret, push_payload),
        },
    )
    assert push_res.status_code == 200
    assert "DEV-2" in push_res.json()["updated_tasks"]

    t2_updated = (await client.get(f"/api/v1/tasks/{t2['id']}", headers=headers)).json()
    assert t2_updated["status"] == "DONE"
