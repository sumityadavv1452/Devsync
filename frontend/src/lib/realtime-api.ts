import { apiClient } from "@/lib/api";
import type {
  NotificationOut,
  NotificationsListResponse,
  PaginatedMessagesResponse,
} from "@/types/realtime";

export async function fetchProjectMessages(
  projectId: string,
  limit = 50,
  before?: string | null
): Promise<PaginatedMessagesResponse> {
  const params: Record<string, string | number> = { limit };
  if (before) params.before = before;

  const { data } = await apiClient.get<PaginatedMessagesResponse>(
    `/projects/${projectId}/messages`,
    { params }
  );
  return data;
}

export async function fetchNotifications(): Promise<NotificationsListResponse> {
  const { data } = await apiClient.get<NotificationsListResponse>("/notifications");
  return data;
}

export async function markAllNotificationsRead(): Promise<{
  updated_count: number;
  unread_count: number;
}> {
  const { data } = await apiClient.patch<{
    updated_count: number;
    unread_count: number;
  }>("/notifications/read-all");
  return data;
}

export async function markNotificationRead(
  notificationId: string
): Promise<NotificationOut> {
  const { data } = await apiClient.patch<NotificationOut>(
    `/notifications/${notificationId}/read`
  );
  return data;
}
