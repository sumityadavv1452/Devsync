from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_db
from app.models.project import Project
from app.models.user import User
from app.schemas.project import ProjectCreate, ProjectOut, ProjectUpdate
from app.services.permissions import require_project_member, require_team_member

router = APIRouter(tags=["Projects"])


@router.post(
    "/teams/{team_id}/projects",
    response_model=ProjectOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a project inside a team",
)
async def create_project(
    team_id: UUID,
    payload: ProjectCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectOut:
    await require_team_member(db=db, team_id=team_id, user_id=current_user.id)

    conflict = (
        await db.execute(
            select(Project.id).where(
                Project.team_id == team_id,
                Project.key == payload.key,
            )
        )
    ).scalar_one_or_none()
    if conflict is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Project key '{payload.key}' already exists in this team",
        )

    project = Project(
        team_id=team_id,
        name=payload.name.strip(),
        key=payload.key,
        description=payload.description.strip() if payload.description else None,
        github_repo_full_name=(
            payload.github_repo_full_name.strip()
            if payload.github_repo_full_name
            else None
        ),
    )
    db.add(project)
    await db.commit()
    await db.refresh(project)
    return ProjectOut.model_validate(project)


@router.get(
    "/teams/{team_id}/projects",
    response_model=list[ProjectOut],
    summary="List projects belonging to a team",
)
async def list_team_projects(
    team_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ProjectOut]:
    await require_team_member(db=db, team_id=team_id, user_id=current_user.id)

    projects = (
        await db.execute(
            select(Project)
            .where(Project.team_id == team_id)
            .order_by(Project.created_at.asc())
        )
    ).scalars().all()
    return [ProjectOut.model_validate(project) for project in projects]


@router.get(
    "/projects/{project_id}",
    response_model=ProjectOut,
    summary="Get project details",
)
async def get_project(
    project_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectOut:
    project, _ = await require_project_member(
        db=db, project_id=project_id, user_id=current_user.id
    )
    return ProjectOut.model_validate(project)


@router.patch(
    "/projects/{project_id}",
    response_model=ProjectOut,
    summary="Update project metadata or linked repository",
)
async def update_project(
    project_id: UUID,
    payload: ProjectUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectOut:
    project, _ = await require_project_member(
        db=db, project_id=project_id, user_id=current_user.id
    )

    updates = payload.model_dump(exclude_unset=True)
    for field, value in updates.items():
        if isinstance(value, str):
            value = value.strip()
        setattr(project, field, value)

    await db.commit()
    await db.refresh(project)
    return ProjectOut.model_validate(project)
