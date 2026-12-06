import asyncio
from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.api.deps import get_current_user, get_db
from app.core.cache import cache_get_json, cache_set_json, team_analytics_cache_key
from app.core.security import decrypt_secret
from app.models.ai_review import AIReview
from app.models.enums import TaskPriority, TaskStatus, TaskType
from app.models.project import Project
from app.models.task import Task
from app.models.team import TeamMember
from app.models.user import User
from app.schemas.analytics import (
    ActivityFeedItem,
    DailyActivityPoint,
    LeaderboardEntry,
    TeamAnalyticsResponse,
)
from app.schemas.auth import UserOut
from app.services.github_service import GitHubAPIError, github_service
from app.services.permissions import require_team_member

router = APIRouter(tags=["Analytics"])


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


@router.get(
    "/teams/{team_id}/analytics",
    response_model=TeamAnalyticsResponse,
    summary="Compute KPI metrics, 14-day velocity, bug distribution, leaderboard, and activity feed for a team",
)
async def get_team_analytics(
    team_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TeamAnalyticsResponse:
    team, _ = await require_team_member(
        db=db, team_id=team_id, user_id=current_user.id
    )

    cache_key = team_analytics_cache_key(team_id)
    cached_payload = await cache_get_json(cache_key)
    if cached_payload is not None:
        return TeamAnalyticsResponse.model_validate(cached_payload)

    projects = (
        await db.execute(select(Project).where(Project.team_id == team_id))
    ).scalars().all()
    project_map = {p.id: p for p in projects}
    project_ids = list(project_map.keys())

    members = (
        await db.execute(
            select(TeamMember)
            .options(joinedload(TeamMember.user))
            .where(TeamMember.team_id == team_id)
        )
    ).scalars().all()

    tasks: list[Task] = []
    reviews: list[AIReview] = []
    if project_ids:
        tasks = list(
            (
                await db.execute(
                    select(Task).where(Task.project_id.in_(project_ids))
                )
            )
            .scalars()
            .all()
        )
        reviews = list(
            (
                await db.execute(
                    select(AIReview)
                    .where(AIReview.project_id.in_(project_ids))
                    .order_by(AIReview.created_at.desc())
                )
            )
            .scalars()
            .all()
        )

    now = datetime.now(timezone.utc)
    cutoff_7d = now - timedelta(days=7)
    cutoff_14d = now - timedelta(days=14)

    open_bugs_count = sum(
        1
        for t in tasks
        if t.type == TaskType.BUG and t.status != TaskStatus.DONE
    )
    tasks_completed_7d = sum(
        1
        for t in tasks
        if t.status == TaskStatus.DONE and _as_utc(t.updated_at) >= cutoff_7d
    )
    tasks_completed_prev_7d = sum(
        1
        for t in tasks
        if t.status == TaskStatus.DONE
        and cutoff_14d <= _as_utc(t.updated_at) < cutoff_7d
    )

    total_prs_reviewed = len(reviews)
    avg_ai_security_score = (
        round(sum(r.security_score for r in reviews) / total_prs_reviewed, 1)
        if total_prs_reviewed > 0
        else 0.0
    )

    tasks_by_status: dict[str, int] = {
        s.value: sum(1 for t in tasks if t.status == s) for s in TaskStatus
    }
    bugs_by_priority: dict[str, int] = {
        p.value: sum(
            1
            for t in tasks
            if t.type == TaskType.BUG
            and t.status != TaskStatus.DONE
            and t.priority == p
        )
        for p in TaskPriority
    }

    # 14-day daily buckets (oldest -> newest)
    today_utc = now.date()
    day_keys: list[str] = []
    daily_completed: dict[str, int] = {}
    daily_commits: dict[str, int] = {}
    day_labels: dict[str, str] = {}
    for offset in range(13, -1, -1):
        d = today_utc - timedelta(days=offset)
        iso = d.isoformat()
        day_keys.append(iso)
        daily_completed[iso] = 0
        daily_commits[iso] = 0
        day_labels[iso] = d.strftime("%b %d")

    for task in tasks:
        if task.status == TaskStatus.DONE:
            d_iso = _as_utc(task.updated_at).date().isoformat()
            if d_iso in daily_completed:
                daily_completed[d_iso] += 1

    # Fetch GitHub commits for linked repos when user has a valid GitHub token
    github_token: str | None = None
    if current_user.github_access_token:
        try:
            github_token = decrypt_secret(current_user.github_access_token)
        except ValueError:
            github_token = None

    commits_by_login: dict[str, int] = {}
    feed_items: list[ActivityFeedItem] = []

    if github_token:
        linked_projects = [p for p in projects if p.github_repo_full_name][:3]

        async def _safe_fetch_commits(proj: Project):
            try:
                return proj, await github_service.get_repo_commits(
                    github_token, proj.github_repo_full_name or "", limit=30
                )
            except GitHubAPIError:
                return proj, []

        commit_results = await asyncio.gather(
            *[_safe_fetch_commits(proj) for proj in linked_projects]
        )
        for proj, commits in commit_results:
            for commit in commits:
                if commit.committed_at is not None:
                    c_dt = _as_utc(commit.committed_at)
                    c_iso = c_dt.date().isoformat()
                    if c_iso in daily_commits:
                        daily_commits[c_iso] += 1
                    feed_items.append(
                        ActivityFeedItem(
                            id=f"gh-{proj.id}-{commit.short_sha}",
                            kind="GITHUB",
                            title=f"{commit.short_sha}: {commit.message.splitlines()[0][:100]}",
                            subtitle=f"Committed by {commit.author_login or commit.author_name} in {proj.github_repo_full_name}",
                            project_id=proj.id,
                            project_key=proj.key,
                            link_url=f"/projects/{proj.id}/code",
                            timestamp=c_dt,
                        )
                    )
                login_key = (commit.author_login or commit.author_name).lower()
                commits_by_login[login_key] = commits_by_login.get(login_key, 0) + 1

    daily_activity = [
        DailyActivityPoint(
            date=d_iso,
            label=day_labels[d_iso],
            tasks_completed=daily_completed[d_iso],
            commits=daily_commits[d_iso],
        )
        for d_iso in day_keys
    ]

    # Leaderboard across team members
    closed_by_user: dict[UUID, int] = {}
    active_by_user: dict[UUID, int] = {}
    for task in tasks:
        uid = task.assignee_id or task.reporter_id
        if task.status == TaskStatus.DONE:
            closed_by_user[uid] = closed_by_user.get(uid, 0) + 1
        else:
            active_by_user[uid] = active_by_user.get(uid, 0) + 1

    leaderboard: list[LeaderboardEntry] = []
    for member in members:
        closed = closed_by_user.get(member.user_id, 0)
        active = active_by_user.get(member.user_id, 0)
        commits_pushed = commits_by_login.get(member.user.username.lower(), 0)
        score = closed * 10 + commits_pushed * 3
        leaderboard.append(
            LeaderboardEntry(
                user=UserOut.from_user(member.user),
                tasks_closed=closed,
                active_tasks=active,
                commits_pushed=commits_pushed,
                score=score,
            )
        )
    leaderboard.sort(
        key=lambda item: (item.score, item.tasks_closed, item.active_tasks),
        reverse=True,
    )

    # Unified Activity Feed (tasks + AI reviews + GitHub commits)
    for task in sorted(tasks, key=lambda t: _as_utc(t.updated_at), reverse=True)[:15]:
        proj = project_map[task.project_id]
        task_key = f"{proj.key}-{task.task_number}"
        feed_items.append(
            ActivityFeedItem(
                id=f"task-{task.id}",
                kind="TASK",
                title=f"{task_key}: {task.title}",
                subtitle=f"{task.type.value} · {task.status.value} · {task.priority.value} priority",
                project_id=proj.id,
                project_key=proj.key,
                link_url=f"/projects/{proj.id}/board?taskKey={task_key}",
                timestamp=_as_utc(task.updated_at),
            )
        )

    for review in reviews[:10]:
        proj = project_map[review.project_id]
        feed_items.append(
            ActivityFeedItem(
                id=f"ai-{review.id}",
                kind="AI_REVIEW",
                title=f"AI Review PR #{review.pr_number}: {review.pr_title}",
                subtitle=f"Security score {review.security_score}/100 · {review.commit_sha[:7]}",
                project_id=proj.id,
                project_key=proj.key,
                link_url=f"/projects/{proj.id}/code",
                timestamp=_as_utc(review.created_at),
            )
        )

    feed_items.sort(key=lambda item: item.timestamp, reverse=True)

    response = TeamAnalyticsResponse(
        team_id=team.id,
        team_name=team.name,
        open_bugs_count=open_bugs_count,
        tasks_completed_7d=tasks_completed_7d,
        tasks_completed_prev_7d=tasks_completed_prev_7d,
        avg_ai_security_score=avg_ai_security_score,
        total_prs_reviewed=total_prs_reviewed,
        total_tasks=len(tasks),
        daily_activity=daily_activity,
        tasks_by_status=tasks_by_status,
        bugs_by_priority=bugs_by_priority,
        developer_leaderboard=leaderboard,
        recent_activity_feed=feed_items[:20],
    )
    await cache_set_json(cache_key, response.model_dump(mode="json"), ttl_seconds=45)
    return response
