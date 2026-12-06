import { apiClient } from "@/lib/api";
import type { AIProgressReport, AIReviewOut } from "@/types/ai";

export async function runPRReview(
  projectId: string,
  prNumber: number,
  options?: { force?: boolean; postComment?: boolean }
): Promise<AIReviewOut> {
  const { data } = await apiClient.post<AIReviewOut>(
    `/projects/${projectId}/prs/${prNumber}/ai-review`,
    {
      force: options?.force ?? false,
      post_comment: options?.postComment ?? false,
    }
  );
  return data;
}

export async function fetchProjectAIReviews(
  projectId: string
): Promise<AIReviewOut[]> {
  const { data } = await apiClient.get<AIReviewOut[]>(
    `/projects/${projectId}/ai-reviews`
  );
  return data;
}

export async function generateProjectProgressReport(
  projectId: string
): Promise<AIProgressReport> {
  const { data } = await apiClient.post<AIProgressReport>(
    `/projects/${projectId}/ai-progress-report`
  );
  return data;
}
