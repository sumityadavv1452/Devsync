import type { ProjectOut, TaskStatus } from "@/types/workspace";

export interface GitHubRepoOut {
  full_name: string;
  name: string;
  private: boolean;
  default_branch: string;
  html_url: string;
  description: string | null;
  updated_at: string | null;
}

export interface GitHubCommitOut {
  sha: string;
  short_sha: string;
  message: string;
  author_name: string;
  author_login: string | null;
  author_avatar_url: string | null;
  html_url: string;
  committed_at: string | null;
  linked_task_keys: string[];
}

export interface GitHubPullOut {
  number: number;
  title: string;
  state: "open" | "closed";
  merged: boolean;
  author_login: string;
  author_avatar_url: string | null;
  head_ref: string;
  base_ref: string;
  html_url: string;
  diff_url: string;
  created_at: string;
  updated_at: string;
  linked_task_keys: string[];
}

export interface LinkedTaskSummary {
  id: string;
  task_key: string;
  title: string;
  status: TaskStatus;
}

export interface GitHubActivityResponse {
  repo_full_name: string;
  commits: GitHubCommitOut[];
  pull_requests: GitHubPullOut[];
  matched_tasks: Record<string, LinkedTaskSummary>;
}

export interface LinkRepoResponse {
  project: ProjectOut;
  webhook_registered: boolean;
  webhook_id: number | null;
  webhook_url: string;
  webhook_message: string | null;
}
