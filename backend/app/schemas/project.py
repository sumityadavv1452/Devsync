from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


class ProjectCreate(BaseModel):
    name: str = Field(min_length=2, max_length=140)
    key: str = Field(
        min_length=2,
        max_length=16,
        pattern=r"^[A-Za-z][A-Za-z0-9]*$",
        description="Short uppercase project key (e.g. DEV) used for task IDs",
    )
    description: str | None = Field(default=None, max_length=2000)
    github_repo_full_name: str | None = Field(default=None, max_length=255)

    @field_validator("key")
    @classmethod
    def uppercase_key(cls, value: str) -> str:
        return value.upper()


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=140)
    description: str | None = Field(default=None, max_length=2000)
    github_repo_full_name: str | None = Field(default=None, max_length=255)


class ProjectOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    team_id: UUID
    name: str
    key: str
    description: str | None = None
    github_repo_full_name: str | None = None
    github_webhook_id: int | None = None
    created_at: datetime
