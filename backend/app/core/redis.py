import asyncio
import logging
import time

import redis.asyncio as aioredis

from app.core.config import settings

logger = logging.getLogger(__name__)

_redis_client: aioredis.Redis | None = None
_redis_loop: asyncio.AbstractEventLoop | None = None
_redis_down_until: float = 0.0
_REDIS_COOLDOWN_SECONDS = 15.0


def get_redis_client() -> aioredis.Redis:
    """Return an async Redis client bound to the active event loop."""
    global _redis_client, _redis_loop
    try:
        current_loop = asyncio.get_running_loop()
    except RuntimeError:
        current_loop = None

    if (
        _redis_client is None
        or _redis_loop is not current_loop
        or (_redis_loop is not None and _redis_loop.is_closed())
    ):
        _redis_client = aioredis.from_url(
            settings.REDIS_URL,
            encoding="utf-8",
            decode_responses=True,
            socket_connect_timeout=0.35,
            socket_timeout=0.5,
        )
        _redis_loop = current_loop
    return _redis_client


def is_redis_circuit_open() -> bool:
    """Return True when Redis recently failed and is in cooldown."""
    return time.monotonic() < _redis_down_until


def mark_redis_unavailable() -> None:
    """Open the Redis cooldown circuit briefly after a connection failure."""
    global _redis_down_until
    _redis_down_until = time.monotonic() + _REDIS_COOLDOWN_SECONDS


def mark_redis_available() -> None:
    """Reset the Redis cooldown circuit after a successful operation."""
    global _redis_down_until
    _redis_down_until = 0.0


async def close_redis_client() -> None:
    """Close the shared Redis client on application shutdown."""
    global _redis_client, _redis_loop
    if _redis_client is not None:
        await _redis_client.aclose()
        _redis_client = None
        _redis_loop = None


async def check_redis_health() -> tuple[bool, str | None]:
    """Check Redis connectivity."""
    try:
        client = get_redis_client()
        await client.ping()
        mark_redis_available()
        return True, None
    except Exception as exc:  # pragma: no cover - runtime connectivity check
        mark_redis_unavailable()
        logger.debug("Redis health check failed: %s", exc)
        return False, str(exc)
