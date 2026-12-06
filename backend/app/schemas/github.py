from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.models.enums import TaskStatus
from app.schemas.project import ProjectOut


class GitHubRepoOut(BaseModel):
    full_name: str
    name: str
    private: bool
    default_branch: str
    html_url: str
    description: str | None = None
    updated_at: datetime | None = None


class GitHubCommitOut(BaseModel):
    sha: str
    short_sha: str
    message: str
    author_name: str
    author_login: str | None = None
    author_avatar_url: str | None = None
    html_url: str
    committed_at: datetime | None = None
    linked_task_keys: list[str] = Field(default_factory=list)


class GitHubPullOut(BaseModel):
    number: int
    title: str
    state: Literal["open", "closed"]
    merged: bool = False
    author_login: str
    author_avatar_url: str | None = None
    head_ref: str
    base_ref: str
    html_url: str
    diff_url: str
    created_at: datetime
    updated_at: datetime
    linked_task_keys: list[str] = Field(default_factory=list)


class LinkedTaskSummary(BaseModel):
    id: UUID
    task_key: str
    title: str
    status: TaskStatus


class GitHubActivityResponse(BaseModel):
    repo_full_name: str
    commits: list[GitHubCommitOut]
    pull_requests: list[GitHubPullOut]
    matched_tasks: dict[str, LinkedTaskSummary] = Field(default_factory=dict)


class LinkRepoRequest(BaseModel):
    repo_full_name: str = Field(
        min_length=3,
        max_length=255,
        pattern=r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$",
        description="GitHub repository full name in 'owner/repo' format",
    )


class LinkRepoResponse(BaseModel):
    project: ProjectOut
    webhook_registered: bool
    webhook_id: int | None = None
    webhook_url: str
    webhook_message: str | None = None


class WebhookProcessResponse(BaseModel):
    status: str
    event: str
    updated_tasks: list[str] = Field(default_factory=list)
