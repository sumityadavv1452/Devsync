from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.notification import Notification
from app.schemas.realtime import NotificationOut
from app.websockets.manager import manager


async def create_and_broadcast_notification(
    db: AsyncSession,
    *,
    user_id: UUID,
    project_id: UUID | None,
    event_type: str,
    title: str,
    body: str,
    link_url: str | None = None,
) -> NotificationOut:
    """Persist a Notification row and push it over the project's WebSocket channel."""
    notification = Notification(
        user_id=user_id,
        project_id=project_id,
        event_type=event_type,
        title=title[:200],
        body=body,
        link_url=link_url,
    )
    db.add(notification)
    await db.commit()
    await db.refresh(notification)

    out = NotificationOut.model_validate(notification)
    if project_id is not None:
        await manager.broadcast_event(
            str(project_id),
            "NOTIFICATION",
            {
                "target_user_id": str(user_id),
                "notification": out.model_dump(mode="json"),
            },
        )
    return out
