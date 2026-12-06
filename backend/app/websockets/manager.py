import asyncio
import inspect
import json
import logging
from collections import defaultdict
from contextlib import suppress
from datetime import datetime, timezone
from typing import Any

from fastapi import WebSocket

from app.core.redis import (
    get_redis_client,
    is_redis_circuit_open,
    mark_redis_available,
    mark_redis_unavailable,
)

logger = logging.getLogger(__name__)


async def _await_redis(value: Any) -> Any:
    if inspect.isawaitable(value):
        return await value
    return value


class ConnectionManager:
    """Multi-worker WebSocket connection manager backed by Redis Pub/Sub."""

    def __init__(self) -> None:
        self._connections: dict[str, set[WebSocket]] = defaultdict(set)
        self._socket_users: dict[WebSocket, dict[str, Any]] = {}
        self._local_presence: dict[str, dict[str, dict[str, Any]]] = defaultdict(dict)
        self._pubsub_tasks: dict[str, asyncio.Task[None]] = {}
        self._pubsub_active: dict[str, bool] = {}

    @staticmethod
    def _channel_name(project_id: str) -> str:
        return f"project:{project_id}:events"

    @staticmethod
    def _presence_set_key(project_id: str) -> str:
        return f"project:{project_id}:online_users"

    @staticmethod
    def _presence_meta_key(project_id: str) -> str:
        return f"project:{project_id}:presence_meta"

    @staticmethod
    def _build_envelope(event_type: str, payload: dict[str, Any]) -> dict[str, Any]:
        return {
            "type": event_type,
            "payload": payload,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }

    async def _fanout_local(self, project_id: str, envelope: dict[str, Any]) -> None:
        sockets = list(self._connections.get(project_id, set()))
        if not sockets:
            return

        stale: list[WebSocket] = []
        for ws in sockets:
            try:
                await ws.send_json(envelope)
            except Exception:
                stale.append(ws)

        for ws in stale:
            self._connections[project_id].discard(ws)
            self._socket_users.pop(ws, None)

    async def _pubsub_listener(self, project_id: str, ready: asyncio.Event) -> None:
        if is_redis_circuit_open():
            self._pubsub_active[project_id] = False
            ready.set()
            return

        channel = self._channel_name(project_id)
        redis = get_redis_client()
        pubsub = redis.pubsub()
        try:
            await pubsub.subscribe(channel)
            mark_redis_available()
            self._pubsub_active[project_id] = True
            ready.set()
            async for message in pubsub.listen():
                if message.get("type") != "message":
                    continue
                raw_data = message.get("data")
                if not isinstance(raw_data, str):
                    continue
                try:
                    envelope = json.loads(raw_data)
                except json.JSONDecodeError:
                    continue
                await self._fanout_local(project_id, envelope)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            mark_redis_unavailable()
            logger.debug("Redis pubsub listener unavailable for %s: %s", project_id, exc)
            self._pubsub_active[project_id] = False
            ready.set()
        finally:
            self._pubsub_active[project_id] = False
            with suppress(Exception):
                await pubsub.unsubscribe(channel)
            with suppress(Exception):
                await pubsub.aclose()

    async def _ensure_pubsub_listener(self, project_id: str) -> None:
        if is_redis_circuit_open():
            return
        existing = self._pubsub_tasks.get(project_id)
        if existing is not None and not existing.done():
            return
        ready = asyncio.Event()
        task = asyncio.create_task(self._pubsub_listener(project_id, ready))
        self._pubsub_tasks[project_id] = task
        with suppress(asyncio.TimeoutError):
            await asyncio.wait_for(ready.wait(), timeout=0.6)

    async def get_online_users(self, project_id: str) -> list[dict[str, Any]]:
        if not is_redis_circuit_open():
            try:
                redis = get_redis_client()
                user_ids = await _await_redis(
                    redis.smembers(self._presence_set_key(project_id))
                )
                mark_redis_available()
                if user_ids:
                    meta_map = await _await_redis(
                        redis.hgetall(self._presence_meta_key(project_id))
                    )
                    users: list[dict[str, Any]] = []
                    for uid in sorted(user_ids):
                        raw_meta = meta_map.get(uid)
                        if raw_meta:
                            with suppress(json.JSONDecodeError):
                                users.append(json.loads(raw_meta))
                                continue
                        local_meta = self._local_presence[project_id].get(uid)
                        if local_meta:
                            users.append(local_meta)
                    if users:
                        return users
            except Exception:
                mark_redis_unavailable()
        return list(self._local_presence.get(project_id, {}).values())

    async def connect(
        self,
        project_id: str,
        websocket: WebSocket,
        user_info: dict[str, Any],
    ) -> None:
        await websocket.accept()
        self._connections[project_id].add(websocket)
        self._socket_users[websocket] = user_info

        user_id = str(user_info["id"])
        self._local_presence[project_id][user_id] = user_info

        await self._ensure_pubsub_listener(project_id)

        if not is_redis_circuit_open():
            try:
                redis = get_redis_client()
                await _await_redis(
                    redis.sadd(self._presence_set_key(project_id), user_id)
                )
                await _await_redis(
                    redis.hset(
                        self._presence_meta_key(project_id),
                        user_id,
                        json.dumps(user_info),
                    )
                )
                mark_redis_available()
            except Exception as exc:
                mark_redis_unavailable()
                logger.debug("Redis presence set failed for %s: %s", project_id, exc)

        online_users = await self.get_online_users(project_id)
        await self.broadcast_event(
            project_id,
            "PRESENCE_UPDATE",
            {"online_users": online_users},
        )

    async def disconnect(self, project_id: str, websocket: WebSocket) -> None:
        user_info = self._socket_users.pop(websocket, None)
        sockets = self._connections.get(project_id)
        if sockets is not None:
            sockets.discard(websocket)

        user_id = str(user_info["id"]) if user_info else None
        still_connected = False
        if user_id and sockets:
            still_connected = any(
                str(self._socket_users.get(ws, {}).get("id")) == user_id
                for ws in sockets
            )

        if user_id and not still_connected:
            self._local_presence[project_id].pop(user_id, None)
            if not is_redis_circuit_open():
                try:
                    redis = get_redis_client()
                    await _await_redis(
                        redis.srem(self._presence_set_key(project_id), user_id)
                    )
                    await _await_redis(
                        redis.hdel(self._presence_meta_key(project_id), user_id)
                    )
                    mark_redis_available()
                except Exception as exc:
                    mark_redis_unavailable()
                    logger.debug(
                        "Redis presence cleanup failed for %s: %s", project_id, exc
                    )

        if not sockets:
            self._connections.pop(project_id, None)
            task = self._pubsub_tasks.pop(project_id, None)
            if task is not None and not task.done():
                task.cancel()
                with suppress(asyncio.CancelledError, Exception):
                    await task
        else:
            online_users = await self.get_online_users(project_id)
            await self.broadcast_event(
                project_id,
                "PRESENCE_UPDATE",
                {"online_users": online_users},
            )

    async def broadcast_event(
        self,
        project_id: str,
        event_type: str,
        payload: dict[str, Any],
    ) -> None:
        envelope = self._build_envelope(event_type, payload)
        if self._pubsub_active.get(project_id):
            try:
                redis = get_redis_client()
                await redis.publish(
                    self._channel_name(project_id), json.dumps(envelope, default=str)
                )
                return
            except Exception as exc:
                logger.debug("Redis publish failed for %s: %s", project_id, exc)

        await self._fanout_local(project_id, envelope)


manager = ConnectionManager()
