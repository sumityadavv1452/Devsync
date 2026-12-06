import { apiClient } from "@/lib/api";
import type {
  ProjectCreatePayload,
  ProjectOut,
  ProjectUpdatePayload,
  TaskCommentOut,
  TaskCreatePayload,
  TaskFilters,
  TaskOut,
  TaskUpdatePayload,
  TeamCreatePayload,
  TeamInvitePayload,
  TeamMemberOut,
  TeamOut,
} from "@/types/workspace";

export async function fetchTeams(): Promise<TeamOut[]> {
  const { data } = await apiClient.get<TeamOut[]>("/teams");
  return data;
}

export async function createTeam(payload: TeamCreatePayload): Promise<TeamOut> {
  const { data } = await apiClient.post<TeamOut>("/teams", payload);
  return data;
}

export async function inviteTeamMember(
  teamId: string,
  payload: TeamInvitePayload
): Promise<TeamMemberOut> {
  const { data } = await apiClient.post<TeamMemberOut>(
    `/teams/${teamId}/invite`,
    payload
  );
  return data;
}

export async function fetchTeamMembers(teamId: string): Promise<TeamMemberOut[]> {
  const { data } = await apiClient.get<TeamMemberOut[]>(
    `/teams/${teamId}/members`
  );
  return data;
}

export async function fetchTeamProjects(teamId: string): Promise<ProjectOut[]> {
  const { data } = await apiClient.get<ProjectOut[]>(
    `/teams/${teamId}/projects`
  );
  return data;
}

export async function createProject(
  teamId: string,
  payload: ProjectCreatePayload
): Promise<ProjectOut> {
  const { data } = await apiClient.post<ProjectOut>(
    `/teams/${teamId}/projects`,
    payload
  );
  return data;
}

export async function fetchProject(projectId: string): Promise<ProjectOut> {
  const { data } = await apiClient.get<ProjectOut>(`/projects/${projectId}`);
  return data;
}

export async function updateProject(
  projectId: string,
  payload: ProjectUpdatePayload
): Promise<ProjectOut> {
  const { data } = await apiClient.patch<ProjectOut>(
    `/projects/${projectId}`,
    payload
  );
  return data;
}

export async function fetchProjectTasks(
  projectId: string,
  filters?: TaskFilters
): Promise<TaskOut[]> {
  const params: Record<string, string> = {};
  if (filters?.status) params.status = filters.status;
  if (filters?.type) params.type = filters.type;
  if (filters?.priority) params.priority = filters.priority;
  if (filters?.assignee_id) params.assignee_id = filters.assignee_id;
  if (filters?.search?.trim()) params.search = filters.search.trim();

  const { data } = await apiClient.get<TaskOut[]>(
    `/projects/${projectId}/tasks`,
    { params }
  );
  return data;
}

export async function createTask(
  projectId: string,
  payload: TaskCreatePayload
): Promise<TaskOut> {
  const { data } = await apiClient.post<TaskOut>(
    `/projects/${projectId}/tasks`,
    payload
  );
  return data;
}

export async function fetchTask(taskId: string): Promise<TaskOut> {
  const { data } = await apiClient.get<TaskOut>(`/tasks/${taskId}`);
  return data;
}

export async function updateTask(
  taskId: string,
  payload: TaskUpdatePayload
): Promise<TaskOut> {
  const { data } = await apiClient.patch<TaskOut>(`/tasks/${taskId}`, payload);
  return data;
}

export async function fetchTaskComments(
  taskId: string
): Promise<TaskCommentOut[]> {
  const { data } = await apiClient.get<TaskCommentOut[]>(
    `/tasks/${taskId}/comments`
  );
  return data;
}

export async function createTaskComment(
  taskId: string,
  content: string
): Promise<TaskCommentOut> {
  const { data } = await apiClient.post<TaskCommentOut>(
    `/tasks/${taskId}/comments`,
    { content }
  );
  return data;
}
