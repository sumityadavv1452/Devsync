from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.enums import TeamRole
from app.models.project import Project
from app.models.task import Task
from app.models.team import Team, TeamMember


async def require_team_member(
    db: AsyncSession,
    team_id: UUID,
    user_id: UUID,
    allowed_roles: set[TeamRole] | None = None,
) -> tuple[Team, TeamMember]:
    """Verify the team exists and the user belongs to it in a single join query."""
    row = (
        await db.execute(
            select(Team, TeamMember)
            .join(TeamMember, TeamMember.team_id == Team.id)
            .where(Team.id == team_id, TeamMember.user_id == user_id)
        )
    ).first()

    if row is None:
        team_exists = (
            await db.execute(select(Team.id).where(Team.id == team_id))
        ).scalar_one_or_none()
        if team_exists is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Team not found",
            )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a member of this team",
        )

    team, membership = row
    if allowed_roles is not None and membership.role not in allowed_roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient team permissions for this action",
        )

    return team, membership


async def require_project_member(
    db: AsyncSession,
    project_id: UUID,
    user_id: UUID,
    allowed_roles: set[TeamRole] | None = None,
) -> tuple[Project, TeamMember]:
    """Verify the project exists and the user belongs to its parent team in one query."""
    row = (
        await db.execute(
            select(Project, TeamMember)
            .join(TeamMember, TeamMember.team_id == Project.team_id)
            .where(Project.id == project_id, TeamMember.user_id == user_id)
        )
    ).first()

    if row is None:
        project_exists = (
            await db.execute(select(Project.id).where(Project.id == project_id))
        ).scalar_one_or_none()
        if project_exists is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Project not found",
            )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a member of this team",
        )

    project, membership = row
    if allowed_roles is not None and membership.role not in allowed_roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient team permissions for this action",
        )

    return project, membership


async def require_task_member(
    db: AsyncSession,
    task_id: UUID,
    user_id: UUID,
) -> tuple[Task, Project, TeamMember]:
    """Verify the task exists and load task+relations, project, and membership in one query."""
    row = (
        await db.execute(
            select(Task, Project, TeamMember)
            .join(Project, Project.id == Task.project_id)
            .join(TeamMember, TeamMember.team_id == Project.team_id)
            .options(selectinload(Task.assignee), selectinload(Task.reporter))
            .where(Task.id == task_id, TeamMember.user_id == user_id)
        )
    ).first()

    if row is None:
        task_exists = (
            await db.execute(select(Task.id).where(Task.id == task_id))
        ).scalar_one_or_none()
        if task_exists is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Task not found",
            )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a member of this team",
        )

    task, project, membership = row
    return task, project, membership
