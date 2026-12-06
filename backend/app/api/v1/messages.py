from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import get_current_user, get_db
from app.models.message import Message
from app.models.user import User
from app.schemas.auth import UserOut
from app.schemas.realtime import MessageOut, PaginatedMessagesResponse
from app.services.permissions import require_project_member

router = APIRouter(tags=["Chat Messages"])


@router.get(
    "/projects/{project_id}/messages",
    response_model=PaginatedMessagesResponse,
    summary="Fetch paginated chat history for a project",
)
async def list_project_messages(
    project_id: UUID,
    limit: int = Query(default=50, ge=1, le=100),
    before: datetime | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PaginatedMessagesResponse:
    await require_project_member(
        db=db, project_id=project_id, user_id=current_user.id
    )

    stmt = (
        select(Message)
        .options(selectinload(Message.sender))
        .where(Message.project_id == project_id)
    )
    if before is not None:
        stmt = stmt.where(Message.created_at < before)

    stmt = stmt.order_by(Message.created_at.desc()).limit(limit + 1)
    rows = list((await db.execute(stmt)).scalars().all())

    has_more = len(rows) > limit
    page_desc = rows[:limit]
    page_asc = list(reversed(page_desc))

    items = [
        MessageOut(
            id=msg.id,
            project_id=msg.project_id,
            sender_id=msg.sender_id,
            content=msg.content,
            created_at=msg.created_at,
            sender=UserOut.from_user(msg.sender),
        )
        for msg in page_asc
    ]
    next_before = items[0].created_at if has_more and items else None

    return PaginatedMessagesResponse(
        items=items,
        has_more=has_more,
        next_before=next_before,
    )
