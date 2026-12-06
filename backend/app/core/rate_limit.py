import inspect
import logging
from typing import Any

from fastapi import Request, Response, status
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint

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


def _resolve_rate_bucket(path: str) -> tuple[str, int, int] | None:
    """Return (bucket_name, max_requests, window_seconds) for sensitive endpoints."""
    if path.startswith("/api/v1/auth/login") or path.startswith("/api/v1/auth/register"):
        return ("auth", 30, 60)
    if path.startswith("/api/v1/auth/refresh"):
        return ("auth_refresh", 40, 60)
    if "/ai-review" in path or "/ai-progress-report" in path:
        return ("ai", 15, 60)
    return None


class RedisRateLimitMiddleware(BaseHTTPMiddleware):
    """Fixed-window Redis rate limiter for auth and AI endpoints."""

    async def dispatch(
        self, request: Request, call_next: RequestResponseEndpoint
    ) -> Response:
        bucket_info = _resolve_rate_bucket(request.url.path)
        if bucket_info is None or request.method == "OPTIONS":
            return await call_next(request)

        bucket_name, limit, window_seconds = bucket_info
        forwarded_for = request.headers.get("x-forwarded-for")
        client_ip = (
            forwarded_for.split(",")[0].strip()
            if forwarded_for
            else (request.client.host if request.client else "unknown")
        )
        redis_key = f"ratelimit:{bucket_name}:{client_ip}"

        remaining: int | None = None
        if not is_redis_circuit_open():
            try:
                redis = get_redis_client()
                current = await _await_redis(redis.incr(redis_key))
                if current == 1:
                    await _await_redis(redis.expire(redis_key, window_seconds))
                mark_redis_available()
                remaining = max(0, limit - int(current))
                if int(current) > limit:
                    return JSONResponse(
                        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                        content={
                            "detail": f"Rate limit exceeded for {bucket_name} endpoints. Try again shortly.",
                            "code": "RATE_LIMIT_EXCEEDED",
                        },
                        headers={
                            "Retry-After": str(window_seconds),
                            "X-RateLimit-Limit": str(limit),
                            "X-RateLimit-Remaining": "0",
                        },
                    )
            except Exception as exc:
                mark_redis_unavailable()
                # Fail open when Redis is unreachable (e.g., offline dev/unit tests)
                logger.debug("Rate limit skipped (Redis unavailable): %s", exc)

        response = await call_next(request)
        if remaining is not None:
            response.headers["X-RateLimit-Limit"] = str(limit)
            response.headers["X-RateLimit-Remaining"] = str(remaining)
        return response
