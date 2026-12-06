from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import get_current_user, get_db
from app.core.cache import cache_delete, team_analytics_cache_key
from app.models.enums import TaskPriority, TaskStatus, TaskType
from app.models.project import Project
from app.models.task import Task, TaskComment
from app.models.team import TeamMember
from app.models.user import User
from app.schemas.auth import UserOut
from app.schemas.task import (
    TaskCommentCreate,
    TaskCommentOut,
    TaskCreate,
    TaskOut,
    TaskUpdate,
)
from app.services.permissions import require_project_member, require_task_member
from app.services.realtime_service import create_and_broadcast_notification
from app.websockets.manager import manager

router = APIRouter(tags=["Tasks & Bugs"])


def _serialize_task(task: Task, project: Project, comment_count: int = 0) -> TaskOut:
    return TaskOut(
        id=task.id,
        project_id=task.project_id,
        task_number=task.task_number,
        task_key=f"{project.key}-{task.task_number}",
        title=task.title,
        description=task.description,
        type=task.type,
        status=task.status,
        priority=task.priority,
        assignee_id=task.assignee_id,
        reporter_id=task.reporter_id,
        linked_pr_url=task.linked_pr_url,
        assignee=UserOut.from_user(task.assignee) if task.assignee else None,
        reporter=UserOut.from_user(task.reporter),
        comment_count=comment_count,
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


async def _validate_assignee_membership(
    db: AsyncSession, team_id: UUID, assignee_id: UUID
) -> None:
    member = (
        await db.execute(
            select(TeamMember.id).where(
                TeamMember.team_id == team_id,
                TeamMember.user_id == assignee_id,
            )
        )
    ).scalar_one_or_none()
    if member is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Assignee must be a member of the project's team",
        )


@router.post(
    "/projects/{project_id}/tasks",
    response_model=TaskOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new task or bug report inside a project",
)
async def create_task(
    project_id: UUID,
    payload: TaskCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TaskOut:
    project, _ = await require_project_member(
        db=db, project_id=project_id, user_id=current_user.id
    )

    if payload.assignee_id is not None:
        await _validate_assignee_membership(db, project.team_id, payload.assignee_id)

    max_number = (
        await db.execute(
            select(func.coalesce(func.max(Task.task_number), 0)).where(
                Task.project_id == project_id
            )
        )
    ).scalar_one()

    task = Task(
        project_id=project_id,
        task_number=int(max_number) + 1,
        title=payload.title.strip(),
        description=payload.description.strip() if payload.description else None,
        type=payload.type,
        status=payload.status,
        priority=payload.priority,
        assignee_id=payload.assignee_id,
        reporter_id=current_user.id,
        linked_pr_url=payload.linked_pr_url.strip() if payload.linked_pr_url else None,
    )
    db.add(task)
    await db.commit()

    loaded = (
        await db.execute(
            select(Task)
            .options(selectinload(Task.assignee), selectinload(Task.reporter))
            .where(Task.id == task.id)
        )
    ).scalar_one()

    task_out = _serialize_task(loaded, project, comment_count=0)
    await cache_delete(team_analytics_cache_key(project.team_id))
    await manager.broadcast_event(
        str(project.id),
        "TASK_CREATED",
        {"task": task_out.model_dump(mode="json")},
    )
    if loaded.assignee_id and loaded.assignee_id != current_user.id:
        await create_and_broadcast_notification(
            db,
            user_id=loaded.assignee_id,
            project_id=project.id,
            event_type="TASK_ASSIGNED",
            title=f"Assigned {task_out.task_key}: {task_out.title}",
            body=f"{current_user.username} assigned you to {task_out.task_key}.",
            link_url=f"/projects/{project.id}/board?taskKey={task_out.task_key}",
        )
    return task_out


@router.get(
    "/projects/{project_id}/tasks",
    response_model=list[TaskOut],
    summary="List and filter tasks/bugs in a project",
)
async def list_project_tasks(
    project_id: UUID,
    status_filter: TaskStatus | None = Query(default=None, alias="status"),
    type_filter: TaskType | None = Query(default=None, alias="type"),
    priority_filter: TaskPriority | None = Query(default=None, alias="priority"),
    assignee_id: UUID | None = Query(default=None),
    search: str | None = Query(default=None, max_length=120),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[TaskOut]:
    project, _ = await require_project_member(
        db=db, project_id=project_id, user_id=current_user.id
    )

    stmt = (
        select(Task)
        .options(selectinload(Task.assignee), selectinload(Task.reporter))
        .where(Task.project_id == project_id)
    )

    if status_filter is not None:
        stmt = stmt.where(Task.status == status_filter)
    if type_filter is not None:
        stmt = stmt.where(Task.type == type_filter)
    if priority_filter is not None:
        stmt = stmt.where(Task.priority == priority_filter)
    if assignee_id is not None:
        stmt = stmt.where(Task.assignee_id == assignee_id)
    if search and search.strip():
        term = search.strip()
        like_term = f"%{term}%"
        search_clauses = [
            Task.title.ilike(like_term),
            Task.description.ilike(like_term),
        ]
        # Match numeric suffix if searching by key like DEV-14 or 14
        key_prefix = f"{project.key}-".upper()
        upper_term = term.upper()
        if upper_term.startswith(key_prefix):
            suffix = upper_term[len(key_prefix) :]
            if suffix.isdigit():
                search_clauses.append(Task.task_number == int(suffix))
        elif term.isdigit():
            search_clauses.append(Task.task_number == int(term))

        stmt = stmt.where(or_(*search_clauses))

    stmt = stmt.order_by(Task.task_number.desc())
    tasks = (await db.execute(stmt)).scalars().all()

    if not tasks:
        return []

    task_ids = [task.id for task in tasks]
    counts_res = await db.execute(
        select(TaskComment.task_id, func.count(TaskComment.id))
        .where(TaskComment.task_id.in_(task_ids))
        .group_by(TaskComment.task_id)
    )
    comment_counts = dict(counts_res.all())

    return [
        _serialize_task(
            task,
            project,
            comment_count=int(comment_counts.get(task.id, 0)),
        )
        for task in tasks
    ]


@router.get(
    "/tasks/{task_id}",
    response_model=TaskOut,
    summary="Get a single task by ID",
)
async def get_task(
    task_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TaskOut:
    task, project, _ = await require_task_member(
        db=db, task_id=task_id, user_id=current_user.id
    )
    comment_count = (
        await db.execute(
            select(func.count(TaskComment.id)).where(TaskComment.task_id == task.id)
        )
    ).scalar_one()
    return _serialize_task(task, project, comment_count=int(comment_count))


@router.patch(
    "/tasks/{task_id}",
    response_model=TaskOut,
    summary="Update task status, priority, assignee, description, or linked PR",
)
async def update_task(
    task_id: UUID,
    payload: TaskUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TaskOut:
    task, project, _ = await require_task_member(
        db=db, task_id=task_id, user_id=current_user.id
    )

    previous_assignee_id = task.assignee_id
    updates = payload.model_dump(exclude_unset=True)
    if "assignee_id" in updates and updates["assignee_id"] is not None:
        await _validate_assignee_membership(db, project.team_id, updates["assignee_id"])

    for field, value in updates.items():
        if isinstance(value, str):
            value = value.strip()
        setattr(task, field, value)

    await db.commit()

    loaded = (
        await db.execute(
            select(Task)
            .options(selectinload(Task.assignee), selectinload(Task.reporter))
            .where(Task.id == task.id)
        )
    ).scalar_one()
    comment_count = (
        await db.execute(
            select(func.count(TaskComment.id)).where(TaskComment.task_id == task.id)
        )
    ).scalar_one()
    task_out = _serialize_task(loaded, project, comment_count=int(comment_count))
    await cache_delete(team_analytics_cache_key(project.team_id))
    await manager.broadcast_event(
        str(project.id),
        "TASK_MOVED",
        {"task": task_out.model_dump(mode="json")},
    )
    if (
        "assignee_id" in updates
        and loaded.assignee_id is not None
        and loaded.assignee_id != previous_assignee_id
        and loaded.assignee_id != current_user.id
    ):
        await create_and_broadcast_notification(
            db,
            user_id=loaded.assignee_id,
            project_id=project.id,
            event_type="TASK_ASSIGNED",
            title=f"Assigned {task_out.task_key}: {task_out.title}",
            body=f"{current_user.username} assigned {task_out.task_key} to you.",
            link_url=f"/projects/{project.id}/board?taskKey={task_out.task_key}",
        )
    return task_out


@router.post(
    "/tasks/{task_id}/comments",
    response_model=TaskCommentOut,
    status_code=status.HTTP_201_CREATED,
    summary="Add a comment to a task",
)
async def create_task_comment(
    task_id: UUID,
    payload: TaskCommentCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TaskCommentOut:
    task, _, _ = await require_task_member(
        db=db, task_id=task_id, user_id=current_user.id
    )

    comment = TaskComment(
        task_id=task.id,
        author_id=current_user.id,
        content=payload.content.strip(),
    )
    db.add(comment)
    await db.commit()
    await db.refresh(comment)

    return TaskCommentOut(
        id=comment.id,
        task_id=comment.task_id,
        author_id=comment.author_id,
        content=comment.content,
        created_at=comment.created_at,
        author=UserOut.from_user(current_user),
    )


@router.get(
    "/tasks/{task_id}/comments",
    response_model=list[TaskCommentOut],
    summary="List comments for a task",
)
async def list_task_comments(
    task_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[TaskCommentOut]:
    task, _, _ = await require_task_member(
        db=db, task_id=task_id, user_id=current_user.id
    )

    comments = (
        await db.execute(
            select(TaskComment)
            .options(selectinload(TaskComment.author))
            .where(TaskComment.task_id == task.id)
            .order_by(TaskComment.created_at.asc())
        )
    ).scalars().all()

    return [
        TaskCommentOut(
            id=comment.id,
            task_id=comment.task_id,
            author_id=comment.author_id,
            content=comment.content,
            created_at=comment.created_at,
            author=UserOut.from_user(comment.author),
        )
        for comment in comments
    ]
