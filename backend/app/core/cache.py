import inspect
import json
import logging
from typing import Any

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


def github_activity_cache_key(project_id: Any) -> str:
    return f"cache:github_activity:{project_id}"


def team_analytics_cache_key(team_id: Any) -> str:
    return f"cache:team_analytics:{team_id}"


def ai_reviews_cache_key(project_id: Any) -> str:
    return f"cache:ai_reviews:{project_id}"


async def cache_get_json(key: str) -> Any | None:
    """Fetch and decode cached JSON from Redis; fails open if Redis is unavailable."""
    if is_redis_circuit_open():
        return None
    try:
        redis = get_redis_client()
        raw = await _await_redis(redis.get(key))
        mark_redis_available()
        if isinstance(raw, str):
            return json.loads(raw)
    except Exception as exc:
        mark_redis_unavailable()
        logger.debug("Redis cache read skipped (%s): %s", key, exc)
    return None


async def cache_set_json(key: str, value: Any, ttl_seconds: int) -> None:
    """Serialize JSON and write it to Redis with TTL; fails open if Redis is unavailable."""
    if is_redis_circuit_open():
        return
    try:
        redis = get_redis_client()
        serialized = json.dumps(value, default=str)
        await _await_redis(redis.setex(key, ttl_seconds, serialized))
        mark_redis_available()
    except Exception as exc:
        mark_redis_unavailable()
        logger.debug("Redis cache write skipped (%s): %s", key, exc)


async def cache_delete(*keys: str) -> None:
    """Invalidate one or more exact cache keys."""
    if not keys or is_redis_circuit_open():
        return
    try:
        redis = get_redis_client()
        await _await_redis(redis.delete(*keys))
        mark_redis_available()
    except Exception as exc:
        mark_redis_unavailable()
        logger.debug("Redis cache delete skipped (%s): %s", keys, exc)
