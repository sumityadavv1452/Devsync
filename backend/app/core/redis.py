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
        redis_url = settings.REDIS_URL.strip()
        is_tls = redis_url.startswith("rediss://")
        timeout_seconds = 2.0 if is_tls else 0.35

        client_kwargs: dict[str, object] = {
            "encoding": "utf-8",
            "decode_responses": True,
            "socket_connect_timeout": timeout_seconds,
            "socket_timeout": 2.0 if is_tls else 0.5,
            "retry_on_timeout": False,
        }
        if is_tls and "ssl_cert_reqs" not in redis_url:
            client_kwargs["ssl_cert_reqs"] = None

        _redis_client = aioredis.from_url(redis_url, **client_kwargs)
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
        try:
            await _redis_client.aclose()
        except Exception as exc:  # pragma: no cover - defensive shutdown guard
            logger.debug("Redis client close skipped: %s", exc)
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
