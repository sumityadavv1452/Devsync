export type FindingSeverity = "CRITICAL" | "WARNING" | "INFO";
export type FindingCategory = "BUG" | "SECURITY" | "PERFORMANCE" | "CLEAN_CODE";
export type SprintHealthStatus = "ON_TRACK" | "AT_RISK" | "BEHIND";

export interface AIFinding {
  severity: FindingSeverity;
  category: FindingCategory;
  file_path: string;
  line_hint: string;
  issue: string;
  suggested_fix: string;
}

export interface AIReviewOut {
  id: string;
  project_id: string;
  pr_number: number;
  pr_title: string;
  commit_sha: string;
  summary: string;
  security_score: number;
  quality_score: number;
  findings: AIFinding[];
  created_at: string;
  cached: boolean;
  posted_to_github: boolean;
}

export interface ProgressMetrics {
  total_tasks: number;
  completed_tasks: number;
  open_bugs: number;
  critical_bugs: number;
  in_review_tasks: number;
  commits_last_7_days: number;
  prs_reviewed_by_ai: number;
}

export interface AIProgressReport {
  project_id: string;
  project_name: string;
  generated_at: string;
  health_status: SprintHealthStatus;
  velocity_summary: string;
  bottlenecks: string[];
  recommended_actions: string[];
  metrics: ProgressMetrics;
}
