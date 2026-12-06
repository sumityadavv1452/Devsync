import { apiClient } from "@/lib/api";
import type {
  GitHubActivityResponse,
  GitHubRepoOut,
  LinkRepoResponse,
} from "@/types/github";

export async function fetchGitHubRepos(): Promise<GitHubRepoOut[]> {
  const { data } = await apiClient.get<GitHubRepoOut[]>("/github/repos");
  return data;
}

export async function linkProjectRepo(
  projectId: string,
  repoFullName: string
): Promise<LinkRepoResponse> {
  const { data } = await apiClient.post<LinkRepoResponse>(
    `/projects/${projectId}/link-repo`,
    { repo_full_name: repoFullName }
  );
  return data;
}

export async function fetchProjectGitHubActivity(
  projectId: string
): Promise<GitHubActivityResponse> {
  const { data } = await apiClient.get<GitHubActivityResponse>(
    `/projects/${projectId}/github/activity`
  );
  return data;
}
