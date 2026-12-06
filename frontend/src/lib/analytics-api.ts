import { apiClient } from "@/lib/api";
import type { TeamAnalyticsResponse } from "@/types/analytics";

export async function fetchTeamAnalytics(
  teamId: string
): Promise<TeamAnalyticsResponse> {
  const { data } = await apiClient.get<TeamAnalyticsResponse>(
    `/teams/${teamId}/analytics`
  );
  return data;
}
