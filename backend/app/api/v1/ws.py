import re
from uuid import UUID

import jwt
from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import decode_token
from app.models.message import Message
from app.models.team import TeamMember
from app.models.user import User
from app.schemas.auth import UserOut
from app.schemas.realtime import MessageOut
from app.services.permissions import require_project_member
from app.services.realtime_service import create_and_broadcast_notification
from app.websockets.manager import manager

router = APIRouter(tags=["WebSockets"])

MENTION_PATTERN = re.compile(r"@([a-zA-Z0-9_-]{3,64})")


@router.websocket("/ws/{project_id}")
async def project_websocket(
    websocket: WebSocket,
    project_id: UUID,
    token: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> None:
    if not token:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    try:
        payload = decode_token(token, expected_type="access")
        user_id = UUID(str(payload["sub"]))
    except (jwt.PyJWTError, ValueError):
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    user = (
        await db.execute(select(User).where(User.id == user_id))
    ).scalar_one_or_none()
    if user is None:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    try:
        project, _ = await require_project_member(
            db=db, project_id=project_id, user_id=user.id
        )
    except HTTPException:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    user_out = UserOut.from_user(user)
    resolved_user_id = user.id
    resolved_username = user.username
    user_info = {
        "id": str(resolved_user_id),
        "username": resolved_username,
        "avatar_url": user.avatar_url,
    }
    resolved_project_id = project.id
    project_key = str(resolved_project_id)
    project_team_id = project.team_id
    project_name = project.name
    # Release DB connection back to pool before entering idle WebSocket loop
    await db.rollback()
    await manager.connect(project_key, websocket, user_info)

    try:
        while True:
            incoming = await websocket.receive_json()
            if not isinstance(incoming, dict):
                continue

            event_type = incoming.get("type")
            event_payload = incoming.get("payload") or {}

            if event_type == "TYPING_INDICATOR":
                await manager.broadcast_event(
                    project_key,
                    "TYPING_INDICATOR",
                    {
                        "user_id": str(resolved_user_id),
                        "username": resolved_username,
                        "is_typing": bool(event_payload.get("is_typing", False)),
                    },
                )

            elif event_type == "CHAT_MESSAGE":
                content = str(event_payload.get("content") or "").strip()
                if not content:
                    continue

                message = Message(
                    project_id=resolved_project_id,
                    sender_id=resolved_user_id,
                    content=content[:4000],
                )
                db.add(message)
                await db.commit()
                await db.refresh(message)

                msg_out = MessageOut(
                    id=message.id,
                    project_id=message.project_id,
                    sender_id=message.sender_id,
                    content=message.content,
                    created_at=message.created_at,
                    sender=user_out,
                )
                await manager.broadcast_event(
                    project_key,
                    "CHAT_MESSAGE",
                    {"message": msg_out.model_dump(mode="json")},
                )

                mentioned_usernames = set(MENTION_PATTERN.findall(content))
                if mentioned_usernames:
                    team_users = (
                        await db.execute(
                            select(User)
                            .join(TeamMember, TeamMember.user_id == User.id)
                            .where(
                                TeamMember.team_id == project_team_id,
                                User.username.in_(mentioned_usernames),
                                User.id != user_id,
                            )
                        )
                    ).scalars().all()
                    for mentioned in team_users:
                        await create_and_broadcast_notification(
                            db,
                            user_id=mentioned.id,
                            project_id=project_id,
                            event_type="MENTION",
                            title=f"{user_out.username} mentioned you in {project_name}",
                            body=content[:180],
                            link_url=f"/projects/{project_id}/chat",
                        )
                await db.rollback()
    except WebSocketDisconnect:
        pass
    finally:
        await manager.disconnect(project_key, websocket)
