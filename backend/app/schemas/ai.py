from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class AIFinding(BaseModel):
    severity: Literal["CRITICAL", "WARNING", "INFO"]
    category: Literal["BUG", "SECURITY", "PERFORMANCE", "CLEAN_CODE"]
    file_path: str
    line_hint: str = ""
    issue: str
    suggested_fix: str


class AIReviewLLMOutput(BaseModel):
    summary: str
    security_score: int = Field(ge=0, le=100)
    quality_score: int = Field(ge=0, le=100)
    findings: list[AIFinding] = Field(default_factory=list)


class AIReviewRequest(BaseModel):
    force: bool = False
    post_comment: bool = False


class AIReviewOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    project_id: UUID
    pr_number: int
    pr_title: str
    commit_sha: str
    summary: str
    security_score: int = Field(ge=0, le=100)
    quality_score: int = Field(ge=0, le=100)
    findings: list[AIFinding] = Field(default_factory=list)
    created_at: datetime
    cached: bool = False
    posted_to_github: bool = False


class AIProgressLLMOutput(BaseModel):
    health_status: Literal["ON_TRACK", "AT_RISK", "BEHIND"]
    velocity_summary: str
    bottlenecks: list[str] = Field(default_factory=list)
    recommended_actions: list[str] = Field(default_factory=list)


class ProgressMetrics(BaseModel):
    total_tasks: int
    completed_tasks: int
    open_bugs: int
    critical_bugs: int
    in_review_tasks: int
    commits_last_7_days: int
    prs_reviewed_by_ai: int


class AIProgressReport(BaseModel):
    project_id: UUID
    project_name: str
    generated_at: datetime
    health_status: Literal["ON_TRACK", "AT_RISK", "BEHIND"]
    velocity_summary: str
    bottlenecks: list[str] = Field(default_factory=list)
    recommended_actions: list[str] = Field(default_factory=list)
    metrics: ProgressMetrics
