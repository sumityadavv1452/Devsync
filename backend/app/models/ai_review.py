import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Integer, JSON, String, Text, Uuid, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base

if TYPE_CHECKING:
    from app.models.project import Project


class AIReview(Base):
    """Automated AI code review record for a pull request."""

    __tablename__ = "ai_reviews"
    __table_args__ = (
        CheckConstraint(
            "security_score >= 0 AND security_score <= 100",
            name="ck_ai_reviews_security_score_range",
        ),
        Index(
            "ix_ai_reviews_project_pr_sha",
            "project_id",
            "pr_number",
            "commit_sha",
        ),
        Index("ix_ai_reviews_project_created_at", "project_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    pr_number: Mapped[int] = mapped_column(Integer, nullable=False)
    pr_title: Mapped[str] = mapped_column(String(300), nullable=False)
    commit_sha: Mapped[str] = mapped_column(String(64), nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    security_score: Mapped[int] = mapped_column(Integer, nullable=False)
    findings_json: Mapped[dict[str, Any] | list[Any]] = mapped_column(
        JSON().with_variant(JSONB(astext_type=Text()), "postgresql"),
        nullable=False,
        default=dict,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    project: Mapped["Project"] = relationship(back_populates="ai_reviews")
