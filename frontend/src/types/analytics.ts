import type { UserOut } from "@/types/auth";

export interface DailyActivityPoint {
  date: string;
  label: string;
  tasks_completed: number;
  commits: number;
}

export interface LeaderboardEntry {
  user: UserOut;
  tasks_closed: number;
  active_tasks: number;
  commits_pushed: number;
  score: number;
}

export interface ActivityFeedItem {
  id: string;
  kind: "TASK" | "AI_REVIEW" | "GITHUB";
  title: string;
  subtitle: string;
  project_id: string;
  project_key: string;
  link_url: string;
  timestamp: string;
}

export interface TeamAnalyticsResponse {
  team_id: string;
  team_name: string;
  open_bugs_count: number;
  tasks_completed_7d: number;
  tasks_completed_prev_7d: number;
  avg_ai_security_score: number;
  total_prs_reviewed: number;
  total_tasks: number;
  daily_activity: DailyActivityPoint[];
  tasks_by_status: Record<string, number>;
  bugs_by_priority: Record<string, number>;
  developer_leaderboard: LeaderboardEntry[];
  recent_activity_feed: ActivityFeedItem[];
}
