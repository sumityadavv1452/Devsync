from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_db
from app.api.v1.github import _get_user_github_token
from app.core.cache import (
    ai_reviews_cache_key,
    cache_delete,
    cache_get_json,
    cache_set_json,
    team_analytics_cache_key,
)
from app.core.security import decrypt_secret
from app.models.ai_review import AIReview
from app.models.user import User
from app.schemas.ai import AIProgressReport, AIReviewOut, AIReviewRequest
from app.services.ai_service import AIServiceError, ai_service, serialize_ai_review
from app.services.github_service import GitHubAPIError
from app.services.permissions import require_project_member
from app.services.realtime_service import create_and_broadcast_notification
from app.websockets.manager import manager

router = APIRouter(tags=["AI Analysis"])


@router.post(
    "/projects/{project_id}/prs/{pr_number}/ai-review",
    response_model=AIReviewOut,
    summary="Run or retrieve cached AI code review for a GitHub Pull Request",
)
async def run_pr_ai_review(
    project_id: UUID,
    pr_number: int,
    force: bool = Query(default=False),
    post_comment: bool = Query(default=False),
    body: AIReviewRequest | None = Body(default=None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AIReviewOut:
    project, _ = await require_project_member(
        db=db, project_id=project_id, user_id=current_user.id
    )
    github_token = _get_user_github_token(current_user)

    resolved_force = force or (body.force if body else False)
    resolved_post_comment = post_comment or (body.post_comment if body else False)

    try:
        review = await ai_service.analyze_pull_request(
            db=db,
            project=project,
            github_token=github_token,
            pr_number=pr_number,
            force=resolved_force,
            post_comment=resolved_post_comment,
        )
    except (GitHubAPIError, AIServiceError) as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    if not review.cached:
        await cache_delete(
            ai_reviews_cache_key(project.id),
            team_analytics_cache_key(project.team_id),
        )
        await manager.broadcast_event(
            str(project.id),
            "AI_REVIEW_COMPLETED",
            {"review": review.model_dump(mode="json")},
        )
        await create_and_broadcast_notification(
            db,
            user_id=current_user.id,
            project_id=project.id,
            event_type="AI_REVIEW_COMPLETED",
            title=f"AI Review ready for PR #{review.pr_number}",
            body=f"Security {review.security_score}/100 · Quality {review.quality_score}/100",
            link_url=f"/projects/{project.id}/code",
        )
    return review


@router.get(
    "/projects/{project_id}/ai-reviews",
    response_model=list[AIReviewOut],
    summary="List historical AI code reviews for a project",
)
async def list_project_ai_reviews(
    project_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[AIReviewOut]:
    await require_project_member(
        db=db, project_id=project_id, user_id=current_user.id
    )

    cache_key = ai_reviews_cache_key(project_id)
    cached_payload = await cache_get_json(cache_key)
    if cached_payload is not None:
        return [AIReviewOut.model_validate(item) for item in cached_payload]

    rows = (
        await db.execute(
            select(AIReview)
            .where(AIReview.project_id == project_id)
            .order_by(AIReview.created_at.desc())
            .limit(50)
        )
    ).scalars().all()
    reviews = [serialize_ai_review(row, cached=True) for row in rows]
    await cache_set_json(
        cache_key,
        [item.model_dump(mode="json") for item in reviews],
        ttl_seconds=300,
    )
    return reviews


@router.post(
    "/projects/{project_id}/ai-progress-report",
    response_model=AIProgressReport,
    summary="Generate an AI sprint health, velocity, and bottleneck analysis report",
)
async def generate_project_progress_report(
    project_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AIProgressReport:
    project, _ = await require_project_member(
        db=db, project_id=project_id, user_id=current_user.id
    )

    github_token: str | None = None
    if current_user.github_access_token:
        try:
            github_token = decrypt_secret(current_user.github_access_token)
        except ValueError:
            github_token = None

    try:
        return await ai_service.analyze_project_progress(
            db=db,
            project=project,
            github_token=github_token,
        )
    except AIServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to generate progress report: {exc}",
        ) from exc
