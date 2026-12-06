from fastapi import APIRouter

from app.core.config import settings
from app.core.database import check_database_health
from app.core.redis import check_redis_health
from app.schemas.health import HealthResponse, ServiceCheck

router = APIRouter(tags=["Health"])


@router.get("/health", response_model=HealthResponse, summary="Service health check")
async def health_check() -> HealthResponse:
    """Return service health along with PostgreSQL and Redis status."""
    db_ok, db_err = await check_database_health()
    redis_ok, redis_err = await check_redis_health()

    overall_status = "ok" if (db_ok and redis_ok) else "degraded"

    return HealthResponse(
        status=overall_status,
        app=settings.APP_NAME,
        version=settings.APP_VERSION,
        environment=settings.APP_ENV,
        services={
            "database": ServiceCheck(status="up" if db_ok else "down", detail=db_err),
            "redis": ServiceCheck(status="up" if redis_ok else "down", detail=redis_err),
        },
    )
