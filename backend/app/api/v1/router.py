from fastapi import APIRouter

from app.api.v1.ai import router as ai_router
from app.api.v1.analytics import router as analytics_router
from app.api.v1.auth import router as auth_router
from app.api.v1.github import router as github_router
from app.api.v1.health import router as health_router
from app.api.v1.messages import router as messages_router
from app.api.v1.notifications import router as notifications_router
from app.api.v1.projects import router as projects_router
from app.api.v1.tasks import router as tasks_router
from app.api.v1.teams import router as teams_router
from app.api.v1.webhooks import router as webhooks_router
from app.api.v1.ws import router as ws_router

api_router = APIRouter()
api_router.include_router(health_router)
api_router.include_router(auth_router)
api_router.include_router(teams_router)
api_router.include_router(projects_router)
api_router.include_router(tasks_router)
api_router.include_router(github_router)
api_router.include_router(webhooks_router)
api_router.include_router(ai_router)
api_router.include_router(messages_router)
api_router.include_router(notifications_router)
api_router.include_router(analytics_router)
api_router.include_router(ws_router)
