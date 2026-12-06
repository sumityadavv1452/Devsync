from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.auth import UserOut


class DailyActivityPoint(BaseModel):
    date: str
    label: str
    tasks_completed: int
    commits: int


class LeaderboardEntry(BaseModel):
    user: UserOut
    tasks_closed: int
    active_tasks: int
    commits_pushed: int
    score: int


class ActivityFeedItem(BaseModel):
    id: str
    kind: Literal["TASK", "AI_REVIEW", "GITHUB"]
    title: str
    subtitle: str
    project_id: UUID
    project_key: str
    link_url: str
    timestamp: datetime


class TeamAnalyticsResponse(BaseModel):
    team_id: UUID
    team_name: str
    open_bugs_count: int
    tasks_completed_7d: int
    tasks_completed_prev_7d: int
    avg_ai_security_score: float
    total_prs_reviewed: int
    total_tasks: int
    daily_activity: list[DailyActivityPoint] = Field(default_factory=list)
    tasks_by_status: dict[str, int] = Field(default_factory=dict)
    bugs_by_priority: dict[str, int] = Field(default_factory=dict)
    developer_leaderboard: list[LeaderboardEntry] = Field(default_factory=list)
    recent_activity_feed: list[ActivityFeedItem] = Field(default_factory=list)
