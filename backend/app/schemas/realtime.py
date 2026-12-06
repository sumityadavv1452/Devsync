from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.auth import UserOut


class PresenceUser(BaseModel):
    id: str
    username: str
    avatar_url: str | None = None


class MessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    project_id: UUID
    sender_id: UUID
    content: str
    created_at: datetime
    sender: UserOut


class PaginatedMessagesResponse(BaseModel):
    items: list[MessageOut]
    has_more: bool
    next_before: datetime | None = None


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    project_id: UUID | None = None
    event_type: str
    title: str
    body: str
    link_url: str | None = None
    is_read: bool
    created_at: datetime


class NotificationsListResponse(BaseModel):
    items: list[NotificationOut]
    unread_count: int


class NotificationsReadAllResponse(BaseModel):
    updated_count: int
    unread_count: int = 0


class WSEventEnvelope(BaseModel):
    type: str
    payload: dict[str, Any] = Field(default_factory=dict)
    timestamp: str
