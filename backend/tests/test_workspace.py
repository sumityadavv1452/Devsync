from collections.abc import AsyncGenerator

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.deps import get_db
from app.main import app
from app.models import Base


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


async def _register_user(
    client: AsyncClient, email: str, username: str
) -> tuple[str, str]:
    res = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": username,
            "password": "StrongPassword123!",
        },
    )
    assert res.status_code == 201
    data = res.json()
    return data["access_token"], data["user"]["id"]


@pytest.mark.asyncio
async def test_team_project_task_and_permission_flow(client: AsyncClient) -> None:
    owner_token, owner_id = await _register_user(client, "owner@devsync.dev", "owner_dev")
    member_token, member_id = await _register_user(client, "member@devsync.dev", "member_dev")
    outsider_token, _ = await _register_user(client, "outsider@devsync.dev", "outsider_dev")

    owner_headers = {"Authorization": f"Bearer {owner_token}"}
    member_headers = {"Authorization": f"Bearer {member_token}"}
    outsider_headers = {"Authorization": f"Bearer {outsider_token}"}

    # 1. Create team
    team_res = await client.post(
        "/api/v1/teams",
        json={"name": "Core Platform"},
        headers=owner_headers,
    )
    assert team_res.status_code == 201
    team = team_res.json()
    assert team["my_role"] == "OWNER"
    team_id = team["id"]

    # 2. Invite member by username
    invite_res = await client.post(
        f"/api/v1/teams/{team_id}/invite",
        json={"identifier": "member_dev", "role": "MEMBER"},
        headers=owner_headers,
    )
    assert invite_res.status_code == 201
    assert invite_res.json()["user"]["id"] == member_id

    # Non-admin member cannot invite others
    forbidden_invite = await client.post(
        f"/api/v1/teams/{team_id}/invite",
        json={"identifier": "outsider_dev", "role": "MEMBER"},
        headers=member_headers,
    )
    assert forbidden_invite.status_code == 403

    # 3. Create project
    proj_res = await client.post(
        f"/api/v1/teams/{team_id}/projects",
        json={
            "name": "DevSync Web",
            "key": "dev",
            "description": "Main web application",
        },
        headers=owner_headers,
    )
    assert proj_res.status_code == 201
    project = proj_res.json()
    assert project["key"] == "DEV"
    project_id = project["id"]

    # Outsider cannot read team projects or project tasks
    outsider_proj = await client.get(
        f"/api/v1/projects/{project_id}", headers=outsider_headers
    )
    assert outsider_proj.status_code == 403

    # 4. Create tasks with sequential numbering
    t1_res = await client.post(
        f"/api/v1/projects/{project_id}/tasks",
        json={
            "title": "Build Kanban drag and drop",
            "type": "FEATURE",
            "status": "TODO",
            "priority": "HIGH",
            "assignee_id": member_id,
        },
        headers=owner_headers,
    )
    assert t1_res.status_code == 201
    t1 = t1_res.json()
    assert t1["task_number"] == 1
    assert t1["task_key"] == "DEV-1"

    t2_res = await client.post(
        f"/api/v1/projects/{project_id}/tasks",
        json={
            "title": "Fix OAuth state cookie expiration",
            "type": "BUG",
            "status": "BACKLOG",
            "priority": "CRITICAL",
        },
        headers=member_headers,
    )
    assert t2_res.status_code == 201
    t2 = t2_res.json()
    assert t2["task_number"] == 2
    assert t2["task_key"] == "DEV-2"

    # Reject assigning non-member
    bad_assign = await client.post(
        f"/api/v1/projects/{project_id}/tasks",
        json={
            "title": "Should fail",
            "assignee_id": "00000000-0000-0000-0000-000000000001",
        },
        headers=owner_headers,
    )
    assert bad_assign.status_code == 400

    # 5. Filter tasks by type, priority, and search key
    bugs_res = await client.get(
        f"/api/v1/projects/{project_id}/tasks?type=BUG&priority=CRITICAL&search=DEV-2",
        headers=member_headers,
    )
    assert bugs_res.status_code == 200
    bugs = bugs_res.json()
    assert len(bugs) == 1
    assert bugs[0]["id"] == t2["id"]

    # 6. Move task status via PATCH
    patch_res = await client.patch(
        f"/api/v1/tasks/{t1['id']}",
        json={"status": "IN_PROGRESS", "assignee_id": None},
        headers=member_headers,
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["status"] == "IN_PROGRESS"
    assert patch_res.json()["assignee_id"] is None

    # 7. Comments
    comment_res = await client.post(
        f"/api/v1/tasks/{t1['id']}/comments",
        json={"content": "Starting implementation now."},
        headers=member_headers,
    )
    assert comment_res.status_code == 201
    assert comment_res.json()["author"]["id"] == member_id

    comments_list = await client.get(
        f"/api/v1/tasks/{t1['id']}/comments",
        headers=owner_headers,
    )
    assert comments_list.status_code == 200
    assert len(comments_list.json()) == 1
    assert owner_id != member_id
