import { create } from "zustand";
import type { PresenceUser, TypingUser } from "@/types/realtime";

type SocketStatus = "disconnected" | "connecting" | "connected";
type SenderFn = ((type: string, payload: Record<string, unknown>) => void) | null;

interface RealtimeState {
  connectionStatus: SocketStatus;
  onlineUsersByProject: Record<string, PresenceUser[]>;
  typingUsersByProject: Record<string, TypingUser[]>;
  chatDrawerOpen: boolean;
  socketSender: SenderFn;
  setConnectionStatus: (status: SocketStatus) => void;
  setOnlineUsers: (projectId: string, users: PresenceUser[]) => void;
  setUserTyping: (
    projectId: string,
    user: TypingUser,
    isTyping: boolean
  ) => void;
  setChatDrawerOpen: (open: boolean) => void;
  toggleChatDrawer: () => void;
  setSocketSender: (sender: SenderFn) => void;
  sendChatMessage: (content: string) => void;
  sendTypingIndicator: (isTyping: boolean) => void;
}

export const useRealtimeStore = create<RealtimeState>((set, get) => ({
  connectionStatus: "disconnected",
  onlineUsersByProject: {},
  typingUsersByProject: {},
  chatDrawerOpen: false,
  socketSender: null,
  setConnectionStatus: (connectionStatus) => set({ connectionStatus }),
  setOnlineUsers: (projectId, users) =>
    set((state) => ({
      onlineUsersByProject: {
        ...state.onlineUsersByProject,
        [projectId]: users,
      },
    })),
  setUserTyping: (projectId, user, isTyping) =>
    set((state) => {
      const current = state.typingUsersByProject[projectId] ?? [];
      const filtered = current.filter((u) => u.user_id !== user.user_id);
      const next = isTyping ? [...filtered, user] : filtered;
      return {
        typingUsersByProject: {
          ...state.typingUsersByProject,
          [projectId]: next,
        },
      };
    }),
  setChatDrawerOpen: (chatDrawerOpen) => set({ chatDrawerOpen }),
  toggleChatDrawer: () =>
    set((state) => ({ chatDrawerOpen: !state.chatDrawerOpen })),
  setSocketSender: (socketSender) => set({ socketSender }),
  sendChatMessage: (content) => {
    const sender = get().socketSender;
    if (sender && content.trim()) {
      sender("CHAT_MESSAGE", { content: content.trim() });
    }
  },
  sendTypingIndicator: (isTyping) => {
    const sender = get().socketSender;
    if (sender) {
      sender("TYPING_INDICATOR", { is_typing: isTyping });
    }
  },
}));
