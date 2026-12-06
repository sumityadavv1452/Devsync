import re
import secrets
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import get_current_user, get_db
from app.models.enums import TeamRole
from app.models.project import Project
from app.models.team import Team, TeamMember
from app.models.user import User
from app.schemas.auth import UserOut
from app.schemas.team import TeamCreate, TeamInviteRequest, TeamMemberOut, TeamOut
from app.services.permissions import require_team_member

router = APIRouter(prefix="/teams", tags=["Teams"])


def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return slug[:100] or f"team-{secrets.token_hex(3)}"


async def _ensure_unique_slug(db: AsyncSession, base_slug: str) -> str:
    existing = await db.execute(select(Team.id).where(Team.slug == base_slug))
    if existing.scalar_one_or_none() is None:
        return base_slug

    for _ in range(5):
        candidate = f"{base_slug[:90]}-{secrets.token_hex(3)}"
        check = await db.execute(select(Team.id).where(Team.slug == candidate))
        if check.scalar_one_or_none() is None:
            return candidate
    return f"team-{secrets.token_hex(6)}"


@router.post(
    "",
    response_model=TeamOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new team and assign creator as OWNER",
)
async def create_team(
    payload: TeamCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TeamOut:
    if payload.slug:
        conflict = (
            await db.execute(select(Team.id).where(Team.slug == payload.slug))
        ).scalar_one_or_none()
        if conflict is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Team slug already exists",
            )
        slug = payload.slug
    else:
        slug = await _ensure_unique_slug(db, _slugify(payload.name))

    team = Team(
        name=payload.name.strip(),
        slug=slug,
        owner_id=current_user.id,
    )
    db.add(team)
    await db.flush()

    owner_membership = TeamMember(
        team_id=team.id,
        user_id=current_user.id,
        role=TeamRole.OWNER,
    )
    db.add(owner_membership)
    await db.commit()
    await db.refresh(team)

    return TeamOut(
        id=team.id,
        name=team.name,
        slug=team.slug,
        owner_id=team.owner_id,
        created_at=team.created_at,
        my_role=TeamRole.OWNER,
        member_count=1,
        project_count=0,
    )


@router.get(
    "",
    response_model=list[TeamOut],
    summary="List teams the current user belongs to",
)
async def list_my_teams(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[TeamOut]:
    member_count_sq = (
        select(func.count(TeamMember.id))
        .where(TeamMember.team_id == Team.id)
        .correlate(Team)
        .scalar_subquery()
    )
    project_count_sq = (
        select(func.count(Project.id))
        .where(Project.team_id == Team.id)
        .correlate(Team)
        .scalar_subquery()
    )

    rows = (
        await db.execute(
            select(
                Team,
                TeamMember.role,
                member_count_sq.label("member_count"),
                project_count_sq.label("project_count"),
            )
            .join(TeamMember, TeamMember.team_id == Team.id)
            .where(TeamMember.user_id == current_user.id)
            .order_by(Team.created_at.asc())
        )
    ).all()

    return [
        TeamOut(
            id=team.id,
            name=team.name,
            slug=team.slug,
            owner_id=team.owner_id,
            created_at=team.created_at,
            my_role=role,
            member_count=int(member_count or 1),
            project_count=int(project_count or 0),
        )
        for team, role, member_count, project_count in rows
    ]


@router.post(
    "/{team_id}/invite",
    response_model=TeamMemberOut,
    status_code=status.HTTP_201_CREATED,
    summary="Invite an existing user to a team by email or username",
)
async def invite_team_member(
    team_id: UUID,
    payload: TeamInviteRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TeamMemberOut:
    await require_team_member(
        db=db,
        team_id=team_id,
        user_id=current_user.id,
        allowed_roles={TeamRole.OWNER, TeamRole.ADMIN},
    )

    if payload.role == TeamRole.OWNER:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot assign OWNER role via invite",
        )

    identifier = payload.identifier.strip()
    target_user = (
        await db.execute(
            select(User).where(
                or_(User.email == identifier.lower(), User.username == identifier)
            )
        )
    ).scalar_one_or_none()
    if target_user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No user found with that email or username",
        )

    existing_member = (
        await db.execute(
            select(TeamMember).where(
                TeamMember.team_id == team_id,
                TeamMember.user_id == target_user.id,
            )
        )
    ).scalar_one_or_none()
    if existing_member is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="User is already a member of this team",
        )

    membership = TeamMember(
        team_id=team_id,
        user_id=target_user.id,
        role=payload.role,
    )
    db.add(membership)
    await db.commit()
    await db.refresh(membership)

    return TeamMemberOut(
        id=membership.id,
        team_id=membership.team_id,
        user_id=membership.user_id,
        role=membership.role,
        joined_at=membership.joined_at,
        user=UserOut.from_user(target_user),
    )


@router.get(
    "/{team_id}/members",
    response_model=list[TeamMemberOut],
    summary="List members of a team",
)
async def list_team_members(
    team_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[TeamMemberOut]:
    await require_team_member(db=db, team_id=team_id, user_id=current_user.id)

    members = (
        await db.execute(
            select(TeamMember)
            .options(selectinload(TeamMember.user))
            .where(TeamMember.team_id == team_id)
            .order_by(TeamMember.joined_at.asc())
        )
    ).scalars().all()

    return [
        TeamMemberOut(
            id=member.id,
            team_id=member.team_id,
            user_id=member.user_id,
            role=member.role,
            joined_at=member.joined_at,
            user=UserOut.from_user(member.user),
        )
        for member in members
    ]
