import type { UserOut } from "@/types/auth";

export interface PresenceUser {
  id: string;
  username: string;
  avatar_url: string | null;
}

export interface TypingUser {
  user_id: string;
  username: string;
}

export interface MessageOut {
  id: string;
  project_id: string;
  sender_id: string;
  content: string;
  created_at: string;
  sender: UserOut;
}

export interface PaginatedMessagesResponse {
  items: MessageOut[];
  has_more: boolean;
  next_before: string | null;
}

export interface NotificationOut {
  id: string;
  user_id: string;
  project_id: string | null;
  event_type: string;
  title: string;
  body: string;
  link_url: string | null;
  is_read: boolean;
  created_at: string;
}

export interface NotificationsListResponse {
  items: NotificationOut[];
  unread_count: number;
}

export interface WSEventEnvelope<T = Record<string, unknown>> {
  type: string;
  payload: T;
  timestamp: string;
}
