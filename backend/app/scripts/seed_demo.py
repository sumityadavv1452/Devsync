"""Seed a realistic demo workspace for DevSync.

Run from /backend:
    python -m app.scripts.seed_demo
"""

import asyncio
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import AsyncSessionLocal
from app.core.security import hash_password
from app.models import (
    AIReview,
    Message,
    Notification,
    Project,
    Task,
    TaskComment,
    TaskPriority,
    TaskStatus,
    TaskType,
    Team,
    TeamMember,
    TeamRole,
    User,
)


async def seed_demo_data(db: AsyncSession) -> None:
    existing_team = (
        await db.execute(select(Team).where(Team.slug == "devsync-engineering"))
    ).scalar_one_or_none()
    if existing_team is not None:
        print("Demo data already seeded (team 'devsync-engineering' exists).")
        return

    demo_password = hash_password("DemoPassword123!")

    async def _get_or_create_user(email: str, username: str) -> User:
        user = (
            await db.execute(select(User).where(User.email == email))
        ).scalar_one_or_none()
        if user is None:
            user = User(
                email=email,
                username=username,
                hashed_password=demo_password,
            )
            db.add(user)
            await db.flush()
        return user

    alex = await _get_or_create_user("alex@devsync.dev", "alex_architect")
    maya = await _get_or_create_user("maya@devsync.dev", "maya_sec")
    sam = await _get_or_create_user("sam@devsync.dev", "sam_frontend")

    team = Team(
        name="DevSync Engineering",
        slug="devsync-engineering",
        owner_id=alex.id,
    )
    db.add(team)
    await db.flush()

    db.add_all(
        [
            TeamMember(team_id=team.id, user_id=alex.id, role=TeamRole.OWNER),
            TeamMember(team_id=team.id, user_id=maya.id, role=TeamRole.ADMIN),
            TeamMember(team_id=team.id, user_id=sam.id, role=TeamRole.MEMBER),
        ]
    )

    platform_proj = Project(
        team_id=team.id,
        name="DevSync Platform",
        key="DEV",
        description="Next.js workspace, Kanban sprints, and real-time collaboration hub.",
        github_repo_full_name="devsync-org/devsync-platform",
    )
    gateway_proj = Project(
        team_id=team.id,
        name="Core API Gateway",
        key="API",
        description="FastAPI webhook ingestion, Redis Pub/Sub, and AI code review pipelines.",
        github_repo_full_name="devsync-org/core-gateway",
    )
    db.add_all([platform_proj, gateway_proj])
    await db.flush()

    now = datetime.now(timezone.utc)

    sample_tasks = [
        (1, "Implement Redis Pub/Sub connection fanout", TaskType.FEATURE, TaskStatus.DONE, TaskPriority.HIGH, alex.id, maya.id, 1),
        (2, "Add constant-time HMAC SHA-256 webhook verifier", TaskType.FEATURE, TaskStatus.DONE, TaskPriority.CRITICAL, maya.id, alex.id, 2),
        (3, "Fix optimistic drag rollback on slow networks", TaskType.BUG, TaskStatus.DONE, TaskPriority.HIGH, sam.id, maya.id, 4),
        (4, "Add structured JSON schema validation for PR reviews", TaskType.FEATURE, TaskStatus.DONE, TaskPriority.MEDIUM, alex.id, alex.id, 6),
        (5, "Prevent concurrent 401 refresh race in Axios interceptor", TaskType.BUG, TaskStatus.IN_REVIEW, TaskPriority.CRITICAL, sam.id, alex.id, 1),
        (6, "Support cursor pagination on project chat messages", TaskType.FEATURE, TaskStatus.IN_PROGRESS, TaskPriority.MEDIUM, maya.id, sam.id, 0),
        (7, "Lockfile exclusion in PR diff chunker", TaskType.BUG, TaskStatus.TODO, TaskPriority.HIGH, alex.id, maya.id, 0),
        (8, "Add keyboard shortcut palette for Kanban triage", TaskType.CHORE, TaskStatus.BACKLOG, TaskPriority.LOW, sam.id, alex.id, 3),
    ]

    created_tasks: list[Task] = []
    for num, title, t_type, status, priority, assignee_id, reporter_id, days_ago in sample_tasks:
        ts = now - timedelta(days=days_ago)
        task = Task(
            project_id=platform_proj.id,
            task_number=num,
            title=title,
            description=f"Tracked engineering item for {title}.",
            type=t_type,
            status=status,
            priority=priority,
            assignee_id=assignee_id,
            reporter_id=reporter_id,
            linked_pr_url=(
                f"https://github.com/devsync-org/devsync-platform/pull/{100 + num}"
                if status in {TaskStatus.DONE, TaskStatus.IN_REVIEW}
                else None
            ),
            created_at=ts - timedelta(days=2),
            updated_at=ts,
        )
        db.add(task)
        created_tasks.append(task)

    db.add(
        Task(
            project_id=gateway_proj.id,
            task_number=1,
            title="Configure Redis rate limiter buckets for auth & AI",
            description="Ensure 429 JSON error responses include Retry-After headers.",
            type=TaskType.FEATURE,
            status=TaskStatus.DONE,
            priority=TaskPriority.HIGH,
            assignee_id=maya.id,
            reporter_id=alex.id,
            created_at=now - timedelta(days=3),
            updated_at=now - timedelta(days=1),
        )
    )
    await db.flush()

    db.add(
        TaskComment(
            task_id=created_tasks[4].id,
            author_id=sam.id,
            content="Single-flight refresh promise is ready for review on PR #105.",
        )
    )

    db.add_all(
        [
            Message(
                project_id=platform_proj.id,
                sender_id=alex.id,
                content="Morning team! Please review #DEV-5 before the release cut.",
            ),
            Message(
                project_id=platform_proj.id,
                sender_id=maya.id,
                content="On it @sam_frontend — security checks on #DEV-2 are green.",
            ),
        ]
    )

    db.add_all(
        [
            AIReview(
                project_id=platform_proj.id,
                pr_number=105,
                pr_title="Harden Axios JWT refresh lock for concurrent 401 responses",
                commit_sha="9f8e7d6c5b4a3210",
                summary="Introduces a shared refresh promise lock to prevent concurrent token refresh storms.",
                security_score=92,
                findings_json={
                    "quality_score": 94,
                    "findings": [
                        {
                            "severity": "WARNING",
                            "category": "CLEAN_CODE",
                            "file_path": "frontend/src/lib/api.ts",
                            "line_hint": "L74",
                            "issue": "Clear stored user state explicitly if refresh fails with 403.",
                            "suggested_fix": "Call logout() inside catch before rejecting the queued requests.",
                        }
                    ],
                },
            ),
            AIReview(
                project_id=gateway_proj.id,
                pr_number=42,
                pr_title="Add Redis sliding-window rate limiter middleware",
                commit_sha="1a2b3c4d5e6f7890",
                summary="Adds IP-based Redis rate limiting on auth and AI endpoints with fail-open resilience.",
                security_score=89,
                findings_json={
                    "quality_score": 90,
                    "findings": [
                        {
                            "severity": "INFO",
                            "category": "PERFORMANCE",
                            "file_path": "backend/app/core/rate_limit.py",
                            "line_hint": "L44",
                            "issue": "Combine INCR and EXPIRE in a Lua script or pipeline for strict atomicity.",
                            "suggested_fix": "Use a Redis pipeline or Lua script for atomic increment + TTL.",
                        }
                    ],
                },
            ),
        ]
    )

    db.add(
        Notification(
            user_id=alex.id,
            project_id=platform_proj.id,
            event_type="AI_REVIEW_COMPLETED",
            title="AI Review ready for PR #105",
            body="Security 92/100 · Quality 94/100",
            link_url=f"/projects/{platform_proj.id}/code",
        )
    )

    await db.commit()
    print(
        "Seeded DevSync demo workspace! Login with alex@devsync.dev / DemoPassword123!"
    )


async def main() -> None:
    async with AsyncSessionLocal() as session:
        await seed_demo_data(session)


if __name__ == "__main__":
    asyncio.run(main())
