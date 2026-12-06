"""add performance indexes

Revision ID: 0003_add_performance_indexes
Revises: 0002_add_notifications
Create Date: 2026-12-06 23:47:00

"""

from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0003_add_performance_indexes"
down_revision: Union[str, None] = "0002_add_notifications"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_index(
        "ix_projects_github_repo_full_name",
        "projects",
        ["github_repo_full_name"],
        unique=False,
    )
    op.create_index(
        "ix_tasks_project_status",
        "tasks",
        ["project_id", "status"],
        unique=False,
    )
    op.create_index(
        "ix_tasks_project_type_status",
        "tasks",
        ["project_id", "type", "status"],
        unique=False,
    )
    op.create_index(
        "ix_tasks_project_updated_at",
        "tasks",
        ["project_id", "updated_at"],
        unique=False,
    )
    op.create_index(
        "ix_messages_project_created_at",
        "messages",
        ["project_id", "created_at"],
        unique=False,
    )
    op.create_index(
        "ix_notifications_user_read_created",
        "notifications",
        ["user_id", "is_read", "created_at"],
        unique=False,
    )
    op.create_index(
        "ix_ai_reviews_project_pr_sha",
        "ai_reviews",
        ["project_id", "pr_number", "commit_sha"],
        unique=False,
    )
    op.create_index(
        "ix_ai_reviews_project_created_at",
        "ai_reviews",
        ["project_id", "created_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_ai_reviews_project_created_at", table_name="ai_reviews")
    op.drop_index("ix_ai_reviews_project_pr_sha", table_name="ai_reviews")
    op.drop_index("ix_notifications_user_read_created", table_name="notifications")
    op.drop_index("ix_messages_project_created_at", table_name="messages")
    op.drop_index("ix_tasks_project_updated_at", table_name="tasks")
    op.drop_index("ix_tasks_project_type_status", table_name="tasks")
    op.drop_index("ix_tasks_project_status", table_name="tasks")
    op.drop_index("ix_projects_github_repo_full_name", table_name="projects")
