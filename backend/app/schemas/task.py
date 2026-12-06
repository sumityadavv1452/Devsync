from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import TaskPriority, TaskStatus, TaskType
from app.schemas.auth import UserOut


class TaskCreate(BaseModel):
    title: str = Field(min_length=2, max_length=240)
    description: str | None = Field(default=None, max_length=10000)
    type: TaskType = Field(default=TaskType.FEATURE)
    status: TaskStatus = Field(default=TaskStatus.TODO)
    priority: TaskPriority = Field(default=TaskPriority.MEDIUM)
    assignee_id: UUID | None = None
    linked_pr_url: str | None = Field(default=None, max_length=512)


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=240)
    description: str | None = Field(default=None, max_length=10000)
    type: TaskType | None = None
    status: TaskStatus | None = None
    priority: TaskPriority | None = None
    assignee_id: UUID | None = None
    linked_pr_url: str | None = Field(default=None, max_length=512)


class TaskOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    project_id: UUID
    task_number: int
    task_key: str
    title: str
    description: str | None = None
    type: TaskType
    status: TaskStatus
    priority: TaskPriority
    assignee_id: UUID | None = None
    reporter_id: UUID
    linked_pr_url: str | None = None
    assignee: UserOut | None = None
    reporter: UserOut
    comment_count: int = 0
    created_at: datetime
    updated_at: datetime


class TaskCommentCreate(BaseModel):
    content: str = Field(min_length=1, max_length=5000)


class TaskCommentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    task_id: UUID
    author_id: UUID
    content: str
    created_at: datetime
    author: UserOut
