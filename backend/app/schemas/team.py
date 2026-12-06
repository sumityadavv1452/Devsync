from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import TeamRole
from app.schemas.auth import UserOut


class TeamCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    slug: str | None = Field(
        default=None,
        min_length=2,
        max_length=120,
        pattern=r"^[a-z0-9-]+$",
    )


class TeamInviteRequest(BaseModel):
    identifier: str = Field(
        min_length=2,
        max_length=320,
        description="Email address or username of the user to invite",
    )
    role: TeamRole = Field(default=TeamRole.MEMBER)


class TeamMemberOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    team_id: UUID
    user_id: UUID
    role: TeamRole
    joined_at: datetime
    user: UserOut


class TeamOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    slug: str
    owner_id: UUID
    created_at: datetime
    my_role: TeamRole
    member_count: int = 1
    project_count: int = 0
