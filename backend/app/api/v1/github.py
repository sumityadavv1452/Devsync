import asyncio
import secrets
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_db
from app.core.cache import (
    cache_delete,
    cache_get_json,
    cache_set_json,
    github_activity_cache_key,
    team_analytics_cache_key,
)
from app.core.config import settings
from app.core.security import decrypt_secret
from app.models.task import Task
from app.models.user import User
from app.schemas.github import (
    GitHubActivityResponse,
    GitHubRepoOut,
    LinkRepoRequest,
    LinkRepoResponse,
    LinkedTaskSummary,
)
from app.schemas.project import ProjectOut
from app.services.github_service import GitHubAPIError, github_service
from app.services.permissions import require_project_member

router = APIRouter(tags=["GitHub"])


def _get_user_github_token(user: User) -> str:
    if not user.github_access_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="GitHub account is not connected. Please reconnect with GitHub.",
        )
    try:
        return decrypt_secret(user.github_access_token)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Stored GitHub token could not be decrypted. Please reconnect with GitHub.",
        ) from exc


@router.get(
    "/github/repos",
    response_model=list[GitHubRepoOut],
    summary="List repositories accessible to the authenticated user's GitHub account",
)
async def list_github_repositories(
    current_user: User = Depends(get_current_user),
) -> list[GitHubRepoOut]:
    token = _get_user_github_token(current_user)
    try:
        return await github_service.list_user_repos(token)
    except GitHubAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.post(
    "/projects/{project_id}/link-repo",
    response_model=LinkRepoResponse,
    summary="Link a GitHub repository to a DevSync project and register a webhook",
)
async def link_project_repository(
    project_id: UUID,
    payload: LinkRepoRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> LinkRepoResponse:
    project, _ = await require_project_member(
        db=db, project_id=project_id, user_id=current_user.id
    )
    token = _get_user_github_token(current_user)

    webhook_secret = secrets.token_hex(32)
    webhook_url = (
        f"{settings.BACKEND_PUBLIC_URL.rstrip('/')}"
        f"{settings.API_V1_PREFIX}/webhooks/github"
    )

    webhook_id, webhook_warning = await github_service.create_repo_webhook(
        token=token,
        repo_full_name=payload.repo_full_name,
        webhook_url=webhook_url,
        secret=webhook_secret,
    )

    project.github_repo_full_name = payload.repo_full_name
    project.webhook_secret = webhook_secret
    project.github_webhook_id = webhook_id

    await db.commit()
    await db.refresh(project)
    await cache_delete(
        github_activity_cache_key(project.id),
        team_analytics_cache_key(project.team_id),
    )

    return LinkRepoResponse(
        project=ProjectOut.model_validate(project),
        webhook_registered=webhook_id is not None,
        webhook_id=webhook_id,
        webhook_url=webhook_url,
        webhook_message=webhook_warning,
    )


@router.get(
    "/projects/{project_id}/github/activity",
    response_model=GitHubActivityResponse,
    summary="Fetch recent commits and pull requests for a project's linked repository",
)
async def get_project_github_activity(
    project_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> GitHubActivityResponse:
    project, _ = await require_project_member(
        db=db, project_id=project_id, user_id=current_user.id
    )
    if not project.github_repo_full_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No GitHub repository is linked to this project",
        )

    cache_key = github_activity_cache_key(project.id)
    cached_payload = await cache_get_json(cache_key)
    if cached_payload is not None:
        return GitHubActivityResponse.model_validate(cached_payload)

    token = _get_user_github_token(current_user)
    try:
        commits, pull_requests = await asyncio.gather(
            github_service.get_repo_commits(token, project.github_repo_full_name),
            github_service.get_repo_pulls(token, project.github_repo_full_name),
        )
    except GitHubAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    referenced_numbers: set[int] = set()
    key_prefix = f"{project.key.upper()}-"
    for commit in commits:
        for key in commit.linked_task_keys:
            if key.startswith(key_prefix):
                suffix = key[len(key_prefix) :]
                if suffix.isdigit():
                    referenced_numbers.add(int(suffix))
    for pr in pull_requests:
        for key in pr.linked_task_keys:
            if key.startswith(key_prefix):
                suffix = key[len(key_prefix) :]
                if suffix.isdigit():
                    referenced_numbers.add(int(suffix))

    matched_tasks: dict[str, LinkedTaskSummary] = {}
    if referenced_numbers:
        rows = (
            await db.execute(
                select(Task).where(
                    Task.project_id == project.id,
                    Task.task_number.in_(referenced_numbers),
                )
            )
        ).scalars().all()
        for task in rows:
            task_key = f"{project.key.upper()}-{task.task_number}"
            matched_tasks[task_key] = LinkedTaskSummary(
                id=task.id,
                task_key=task_key,
                title=task.title,
                status=task.status,
            )

    response = GitHubActivityResponse(
        repo_full_name=project.github_repo_full_name,
        commits=commits,
        pull_requests=pull_requests,
        matched_tasks=matched_tasks,
    )
    await cache_set_json(cache_key, response.model_dump(mode="json"), ttl_seconds=60)
    return response
