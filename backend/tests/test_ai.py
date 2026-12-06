from collections.abc import AsyncGenerator
from datetime import datetime, timezone
from unittest.mock import AsyncMock, patch
from uuid import UUID

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.deps import get_db
from app.core.security import encrypt_secret
from app.main import app
from app.models import Base, Project, User
from app.schemas.ai import AIFinding, AIProgressLLMOutput, AIReviewLLMOutput
from app.schemas.github import GitHubCommitOut
from app.services.ai_service import prepare_diff_for_ai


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


def test_prepare_diff_filters_lockfiles_and_truncates() -> None:
    sample_diff = (
        "diff --git a/package-lock.json b/package-lock.json\n"
        "--- a/package-lock.json\n+++ b/package-lock.json\n"
        + ("+lockline\n" * 200)
        + "diff --git a/uv.lock b/uv.lock\n+uvlock\n"
        + "diff --git a/backend/app/main.py b/backend/app/main.py\n"
        + "--- a/backend/app/main.py\n+++ b/backend/app/main.py\n"
        + ("+print('ok')\n" * 2000)
    )
    prepared, skipped = prepare_diff_for_ai(sample_diff, max_chars=15000)
    assert "package-lock.json" in skipped
    assert "uv.lock" in skipped
    assert "package-lock.json" not in prepared
    assert "backend/app/main.py" in prepared
    assert len(prepared) <= 15100

    empty_prepared, _ = prepare_diff_for_ai("", max_chars=15000)
    assert empty_prepared == ""


@pytest.mark.asyncio
async def test_ai_pr_review_caching_and_progress_report(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    reg_res = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "ai@devsync.dev",
            "username": "ai_lead",
            "password": "StrongPassword123!",
        },
    )
    assert reg_res.status_code == 201
    token = reg_res.json()["access_token"]
    user_id = reg_res.json()["user"]["id"]
    headers = {"Authorization": f"Bearer {token}"}

    user = (
        await db_session.execute(select(User).where(User.id == UUID(user_id)))
    ).scalar_one()
    user.github_access_token = encrypt_secret("gho_ai_test")
    await db_session.commit()

    team_id = (
        await client.post("/api/v1/teams", json={"name": "AI Team"}, headers=headers)
    ).json()["id"]
    project_id = (
        await client.post(
            f"/api/v1/teams/{team_id}/projects",
            json={"name": "AI Engine", "key": "AIE"},
            headers=headers,
        )
    ).json()["id"]

    project = (
        await db_session.execute(select(Project).where(Project.id == UUID(project_id)))
    ).scalar_one()
    project.github_repo_full_name = "acme/ai-engine"
    await db_session.commit()

    await client.post(
        f"/api/v1/projects/{project_id}/tasks",
        json={"title": "Fix race condition", "type": "BUG", "priority": "CRITICAL"},
        headers=headers,
    )

    pr_meta = {
        "number": 42,
        "title": "Harden JWT refresh flow",
        "body": "Adds single-flight refresh lock",
        "head_sha": "deadbeef1234567",
        "html_url": "https://github.com/acme/ai-engine/pull/42",
        "state": "open",
        "merged": False,
        "author_login": "ai_lead",
    }
    raw_diff = (
        "diff --git a/app/auth.py b/app/auth.py\n"
        "--- a/app/auth.py\n+++ b/app/auth.py\n"
        "@@ -1,2 +1,4 @@\n+def refresh():\n+    return True\n"
    )
    mock_review_output = AIReviewLLMOutput(
        summary="Refactors JWT refresh locking safely.",
        security_score=88,
        quality_score=91,
        findings=[
            AIFinding(
                severity="WARNING",
                category="SECURITY",
                file_path="app/auth.py",
                line_hint="L2",
                issue="Refresh endpoint should rotate JTI claims.",
                suggested_fix="Revoke prior refresh token JTI on rotation.",
            )
        ],
    )

    with (
        patch(
            "app.services.ai_service.github_service.get_pull_request_details",
            new=AsyncMock(return_value=pr_meta),
        ),
        patch(
            "app.services.ai_service.github_service.get_pr_diff",
            new=AsyncMock(return_value=raw_diff),
        ),
        patch(
            "app.services.ai_service.github_service.post_pr_comment",
            new=AsyncMock(return_value=True),
        ),
        patch(
            "app.services.ai_service.ai_service._call_llm_json",
            new=AsyncMock(return_value=mock_review_output),
        ) as mock_llm,
    ):
        first_res = await client.post(
            f"/api/v1/projects/{project_id}/prs/42/ai-review?post_comment=true",
            headers=headers,
        )
        assert first_res.status_code == 200
        first_data = first_res.json()
        assert first_data["cached"] is False
        assert first_data["posted_to_github"] is True
        assert first_data["security_score"] == 88
        assert first_data["quality_score"] == 91
        assert len(first_data["findings"]) == 1
        assert mock_llm.await_count == 1

        # Second call with same commit SHA uses DB cache without calling LLM
        second_res = await client.post(
            f"/api/v1/projects/{project_id}/prs/42/ai-review",
            headers=headers,
        )
        assert second_res.status_code == 200
        assert second_res.json()["cached"] is True
        assert mock_llm.await_count == 1

        # Force=true bypasses cache
        forced_res = await client.post(
            f"/api/v1/projects/{project_id}/prs/42/ai-review?force=true",
            headers=headers,
        )
        assert forced_res.status_code == 200
        assert forced_res.json()["cached"] is False
        assert mock_llm.await_count == 2

    # List historical reviews
    list_res = await client.get(
        f"/api/v1/projects/{project_id}/ai-reviews", headers=headers
    )
    assert list_res.status_code == 200
    assert len(list_res.json()) == 2

    # Sprint & Progress Report
    mock_commits = [
        GitHubCommitOut(
            sha="1111111",
            short_sha="1111111",
            message="feat: add tests",
            author_name="ai_lead",
            html_url="https://github.com/acme/ai-engine/commit/1111111",
            committed_at=datetime.now(timezone.utc),
        )
    ]
    mock_progress_output = AIProgressLLMOutput(
        health_status="AT_RISK",
        velocity_summary="1 commit in the last 7 days with 1 critical bug open.",
        bottlenecks=["Critical bug open: Fix race condition"],
        recommended_actions=["Prioritize AIE-1 before merging feature PRs."],
    )
    with (
        patch(
            "app.services.ai_service.github_service.get_repo_commits",
            new=AsyncMock(return_value=mock_commits),
        ),
        patch(
            "app.services.ai_service.ai_service._call_llm_json",
            new=AsyncMock(return_value=mock_progress_output),
        ),
    ):
        report_res = await client.post(
            f"/api/v1/projects/{project_id}/ai-progress-report",
            headers=headers,
        )
        assert report_res.status_code == 200
        report = report_res.json()
        assert report["health_status"] == "AT_RISK"
        assert report["metrics"]["critical_bugs"] == 1
        assert report["metrics"]["commits_last_7_days"] == 1
        assert report["metrics"]["prs_reviewed_by_ai"] == 2
