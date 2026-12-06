import type { UserOut } from "@/types/auth";

export type TeamRole = "OWNER" | "ADMIN" | "MEMBER";
export type TaskType = "FEATURE" | "BUG" | "CHORE";
export type TaskStatus =
  | "BACKLOG"
  | "TODO"
  | "IN_PROGRESS"
  | "IN_REVIEW"
  | "DONE";
export type TaskPriority = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface TeamOut {
  id: string;
  name: string;
  slug: string;
  owner_id: string;
  created_at: string;
  my_role: TeamRole;
  member_count: number;
  project_count: number;
}

export interface TeamMemberOut {
  id: string;
  team_id: string;
  user_id: string;
  role: TeamRole;
  joined_at: string;
  user: UserOut;
}

export interface TeamCreatePayload {
  name: string;
  slug?: string;
}

export interface TeamInvitePayload {
  identifier: string;
  role: TeamRole;
}

export interface ProjectOut {
  id: string;
  team_id: string;
  name: string;
  key: string;
  description: string | null;
  github_repo_full_name: string | null;
  github_webhook_id: number | null;
  created_at: string;
}

export interface ProjectCreatePayload {
  name: string;
  key: string;
  description?: string;
  github_repo_full_name?: string;
}

export interface ProjectUpdatePayload {
  name?: string;
  description?: string | null;
  github_repo_full_name?: string | null;
}

export interface TaskOut {
  id: string;
  project_id: string;
  task_number: number;
  task_key: string;
  title: string;
  description: string | null;
  type: TaskType;
  status: TaskStatus;
  priority: TaskPriority;
  assignee_id: string | null;
  reporter_id: string;
  linked_pr_url: string | null;
  assignee: UserOut | null;
  reporter: UserOut;
  comment_count: number;
  created_at: string;
  updated_at: string;
}

export interface TaskCreatePayload {
  title: string;
  description?: string;
  type?: TaskType;
  status?: TaskStatus;
  priority?: TaskPriority;
  assignee_id?: string | null;
  linked_pr_url?: string | null;
}

export interface TaskUpdatePayload {
  title?: string;
  description?: string | null;
  type?: TaskType;
  status?: TaskStatus;
  priority?: TaskPriority;
  assignee_id?: string | null;
  linked_pr_url?: string | null;
}

export interface TaskFilters {
  status?: TaskStatus;
  type?: TaskType;
  priority?: TaskPriority;
  assignee_id?: string;
  search?: string;
}

export interface TaskCommentOut {
  id: string;
  task_id: string;
  author_id: string;
  content: string;
  created_at: string;
  author: UserOut;
}
