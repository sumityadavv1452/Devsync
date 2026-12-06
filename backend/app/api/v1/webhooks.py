import hashlib
import hmac
import json
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cache import (
    cache_delete,
    github_activity_cache_key,
    team_analytics_cache_key,
)
from app.core.database import get_db
from app.models.enums import TaskStatus
from app.models.project import Project
from app.models.task import Task
from app.schemas.github import WebhookProcessResponse
from app.services.github_service import extract_closing_task_keys, extract_task_keys
from app.services.realtime_service import create_and_broadcast_notification
from app.websockets.manager import manager

router = APIRouter(prefix="/webhooks", tags=["Webhooks"])


def _verify_signature(secret: str, raw_body: bytes, signature_header: str | None) -> bool:
    if not signature_header or not signature_header.startswith("sha256="):
        return False
    expected = "sha256=" + hmac.new(
        secret.encode("utf-8"),
        raw_body,
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(expected, signature_header)


def _extract_project_task_numbers(
    project: Project, keys: list[str] | set[str]
) -> set[int]:
    prefix = f"{project.key.upper()}-"
    numbers: set[int] = set()
    for key in keys:
        upper_key = key.upper()
        if upper_key.startswith(prefix):
            suffix = upper_key[len(prefix) :]
            if suffix.isdigit():
                numbers.add(int(suffix))
    return numbers


@router.post(
    "/github",
    response_model=WebhookProcessResponse,
    summary="Receive and process GitHub repository webhook events",
)
async def github_webhook(
    request: Request,
    x_github_event: str = Header(default="ping", alias="X-GitHub-Event"),
    x_hub_signature_256: str | None = Header(default=None, alias="X-Hub-Signature-256"),
    db: AsyncSession = Depends(get_db),
) -> WebhookProcessResponse:
    raw_body = await request.body()
    try:
        payload: dict[str, Any] = json.loads(raw_body.decode("utf-8") or "{}")
    except json.JSONDecodeError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid JSON webhook payload",
        ) from exc

    repo_full_name = (payload.get("repository") or {}).get("full_name")
    if not repo_full_name:
        if x_github_event == "ping":
            return WebhookProcessResponse(status="ok", event="ping", updated_tasks=[])
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Missing repository.full_name in webhook payload",
        )

    projects = (
        await db.execute(
            select(Project).where(
                func.lower(Project.github_repo_full_name) == repo_full_name.lower()
            )
        )
    ).scalars().all()

    if not projects:
        return WebhookProcessResponse(
            status="ignored", event=x_github_event, updated_tasks=[]
        )

    verified_projects = [
        project
        for project in projects
        if _verify_signature(project.webhook_secret, raw_body, x_hub_signature_256)
    ]
    if not verified_projects:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid X-Hub-Signature-256 webhook signature",
        )

    if x_github_event == "ping":
        return WebhookProcessResponse(status="ok", event="ping", updated_tasks=[])

    updated_task_keys: list[str] = []
    updated_events: list[tuple[Project, Task, str]] = []

    for project in verified_projects:
        if x_github_event == "push":
            commits = payload.get("commits") or []
            for commit in commits:
                message = commit.get("message") or ""
                all_keys = extract_task_keys(message)
                closing_keys = extract_closing_task_keys(message)
                numbers = _extract_project_task_numbers(project, all_keys)
                if not numbers:
                    continue

                tasks = (
                    await db.execute(
                        select(Task).where(
                            Task.project_id == project.id,
                            Task.task_number.in_(numbers),
                        )
                    )
                ).scalars().all()
                for task in tasks:
                    task_key = f"{project.key.upper()}-{task.task_number}"
                    if task_key in closing_keys:
                        task.status = TaskStatus.DONE
                        updated_task_keys.append(task_key)
                        updated_events.append((project, task, task_key))
                    elif task.status in {TaskStatus.BACKLOG, TaskStatus.TODO}:
                        task.status = TaskStatus.IN_PROGRESS
                        updated_task_keys.append(task_key)
                        updated_events.append((project, task, task_key))

        elif x_github_event == "pull_request":
            action = payload.get("action")
            pr = payload.get("pull_request") or {}
            pr_url = pr.get("html_url")
            merged = bool(pr.get("merged", False))
            head_ref = (pr.get("head") or {}).get("ref") or ""
            combined_text = f"{pr.get('title', '')}\n{pr.get('body') or ''}\n{head_ref}"
            all_keys = extract_task_keys(combined_text)
            numbers = _extract_project_task_numbers(project, all_keys)
            if numbers:
                tasks = (
                    await db.execute(
                        select(Task).where(
                            Task.project_id == project.id,
                            Task.task_number.in_(numbers),
                        )
                    )
                ).scalars().all()
                for task in tasks:
                    task_key = f"{project.key.upper()}-{task.task_number}"
                    if pr_url:
                        task.linked_pr_url = pr_url
                    if action == "closed" and merged:
                        task.status = TaskStatus.DONE
                        updated_task_keys.append(task_key)
                        updated_events.append((project, task, task_key))
                    elif (
                        action
                        in {"opened", "reopened", "synchronize", "ready_for_review"}
                        and task.status != TaskStatus.DONE
                    ):
                        task.status = TaskStatus.IN_REVIEW
                        updated_task_keys.append(task_key)
                        updated_events.append((project, task, task_key))

        elif x_github_event == "issues":
            action = payload.get("action")
            issue = payload.get("issue") or {}
            combined_text = f"{issue.get('title', '')}\n{issue.get('body') or ''}"
            numbers = _extract_project_task_numbers(
                project, extract_task_keys(combined_text)
            )
            if action == "closed" and numbers:
                tasks = (
                    await db.execute(
                        select(Task).where(
                            Task.project_id == project.id,
                            Task.task_number.in_(numbers),
                        )
                    )
                ).scalars().all()
                for task in tasks:
                    task_key = f"{project.key.upper()}-{task.task_number}"
                    task.status = TaskStatus.DONE
                    updated_task_keys.append(task_key)
                    updated_events.append((project, task, task_key))

    await db.commit()
    for proj in verified_projects:
        await cache_delete(
            github_activity_cache_key(proj.id),
            team_analytics_cache_key(proj.team_id),
        )
    for proj, task_obj, task_key in updated_events:
        await manager.broadcast_event(
            str(proj.id),
            "TASK_MOVED",
            {
                "task_id": str(task_obj.id),
                "task_key": task_key,
                "status": task_obj.status.value,
                "source": f"github:{x_github_event}",
            },
        )
        notify_user_id = task_obj.assignee_id or task_obj.reporter_id
        await create_and_broadcast_notification(
            db,
            user_id=notify_user_id,
            project_id=proj.id,
            event_type="GITHUB_WEBHOOK",
            title=f"{task_key} moved to {task_obj.status.value}",
            body=f"GitHub {x_github_event} webhook updated {task_key}.",
            link_url=f"/projects/{proj.id}/board?taskKey={task_key}",
        )

    return WebhookProcessResponse(
        status="processed",
        event=x_github_event,
        updated_tasks=list(dict.fromkeys(updated_task_keys)),
    )
