"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useAuthStore } from "@/store/use-auth-store";
import { useRealtimeStore } from "@/store/use-realtime-store";
import type {
  MessageOut,
  NotificationOut,
  PaginatedMessagesResponse,
  PresenceUser,
  WSEventEnvelope,
} from "@/types/realtime";

const WS_BASE_URL =
  process.env.NEXT_PUBLIC_WS_URL ??
  (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(
    /^http/,
    "ws"
  );

const POLLING_FALLBACK_INTERVAL_MS = 5000;
const MAX_HANDSHAKE_RETRIES = 2;

export function useProjectSocket(projectId: string | null) {
  const queryClient = useQueryClient();
  const accessToken = useAuthStore((s) => s.accessToken);
  const currentUser = useAuthStore((s) => s.user);
  const [isPollingFallback, setIsPollingFallback] = useState(false);

  const {
    setConnectionStatus,
    setOnlineUsers,
    setUserTyping,
    setSocketSender,
  } = useRealtimeStore();

  const socketRef = useRef<WebSocket | null>(null);
  const typingTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>(
    {}
  );

  useEffect(() => {
    if (!projectId || !accessToken) {
      setConnectionStatus("disconnected");
      setSocketSender(null);
      setIsPollingFallback(false);
      return;
    }

    let isDisposed = false;
    let reconnectAttempt = 0;
    let handshakeFailures = 0;
    let hasOpenedOnce = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    const activeTypingTimers = typingTimersRef.current;

    const connect = () => {
      if (isDisposed) return;
      setConnectionStatus("connecting");

      let openedThisAttempt = false;
      const wsUrl = `${WS_BASE_URL}/api/v1/ws/${projectId}?token=${encodeURIComponent(accessToken)}`;
      const ws = new WebSocket(wsUrl);
      socketRef.current = ws;

      ws.onopen = () => {
        if (isDisposed) {
          ws.close();
          return;
        }
        openedThisAttempt = true;
        hasOpenedOnce = true;
        reconnectAttempt = 0;
        handshakeFailures = 0;
        setIsPollingFallback(false);
        setConnectionStatus("connected");
        setSocketSender((type, payload) => {
          if (ws.readyState !== WebSocket.OPEN) {
            return;
          }
          const senderUser = useAuthStore.getState().user;
          if (type === "CHAT_MESSAGE" && senderUser) {
            const rawContent = String(payload.content ?? "").trim();
            if (rawContent) {
              const nowIso = new Date().toISOString();
              const optimisticMsg: MessageOut = {
                id: `optimistic-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                project_id: projectId,
                sender_id: senderUser.id,
                content: rawContent,
                created_at: nowIso,
                sender: senderUser,
              };
              queryClient.setQueryData<PaginatedMessagesResponse>(
                ["project-messages", projectId],
                (old: PaginatedMessagesResponse | undefined) => {
                  if (!old) {
                    return {
                      items: [optimisticMsg],
                      has_more: false,
                      next_before: null,
                    };
                  }
                  return { ...old, items: [...old.items, optimisticMsg] };
                }
              );
            }
          }
          ws.send(JSON.stringify({ type, payload }));
        });
      };

      ws.onmessage = (event) => {
        let parsed: WSEventEnvelope;
        try {
          parsed = JSON.parse(event.data) as WSEventEnvelope;
        } catch {
          return;
        }

        const { type, payload } = parsed;

        if (type === "PRESENCE_UPDATE") {
          const users = (payload.online_users as PresenceUser[]) ?? [];
          setOnlineUsers(projectId, users);
          return;
        }

        if (type === "TYPING_INDICATOR") {
          const userId = String(payload.user_id ?? "");
          const username = String(payload.username ?? "");
          const isTyping = Boolean(payload.is_typing);
          if (!userId || userId === currentUser?.id) return;

          setUserTyping(projectId, { user_id: userId, username }, isTyping);

          if (activeTypingTimers[userId]) {
            clearTimeout(activeTypingTimers[userId]);
          }
          if (isTyping) {
            activeTypingTimers[userId] = setTimeout(() => {
              setUserTyping(projectId, { user_id: userId, username }, false);
            }, 3500);
          }
          return;
        }

        if (type === "CHAT_MESSAGE") {
          const msg = payload.message as MessageOut | undefined;
          if (!msg) return;
          queryClient.setQueryData<PaginatedMessagesResponse>(
            ["project-messages", projectId],
            (old: PaginatedMessagesResponse | undefined) => {
              if (!old) {
                return { items: [msg], has_more: false, next_before: null };
              }
              if (old.items.some((item: MessageOut) => item.id === msg.id)) {
                return old;
              }
              const optimisticIdx = old.items.findIndex(
                (item: MessageOut) =>
                  item.id.startsWith("optimistic-") &&
                  item.sender_id === msg.sender_id &&
                  item.content === msg.content
              );
              if (optimisticIdx !== -1) {
                const nextItems = [...old.items];
                nextItems[optimisticIdx] = msg;
                return { ...old, items: nextItems };
              }
              return { ...old, items: [...old.items, msg] };
            }
          );
          return;
        }

        if (type === "TASK_MOVED" || type === "TASK_CREATED") {
          queryClient.invalidateQueries({
            queryKey: ["project-tasks", projectId],
          });
          return;
        }

        if (type === "AI_REVIEW_COMPLETED") {
          queryClient.invalidateQueries({
            queryKey: ["project-ai-reviews", projectId],
          });
          return;
        }

        if (type === "NOTIFICATION") {
          const targetUserId = String(payload.target_user_id ?? "");
          const notif = payload.notification as NotificationOut | undefined;
          if (targetUserId && targetUserId === currentUser?.id) {
            queryClient.invalidateQueries({ queryKey: ["notifications"] });
            if (notif) {
              toast.info(notif.title, { description: notif.body });
            }
          }
        }
      };

      ws.onclose = () => {
        setSocketSender(null);
        if (isDisposed) {
          setConnectionStatus("disconnected");
          return;
        }
        if (!openedThisAttempt) {
          handshakeFailures += 1;
          setIsPollingFallback(true);
        }
        // If the server never accepted a WebSocket handshake (e.g. Vercel serverless),
        // stop retrying after a couple of checks and rely on 5-second polling.
        if (!hasOpenedOnce && handshakeFailures >= MAX_HANDSHAKE_RETRIES) {
          setConnectionStatus("disconnected");
          return;
        }
        setConnectionStatus("connecting");
        const delayMs = Math.min(1000 * 2 ** reconnectAttempt, 30000);
        reconnectAttempt += 1;
        reconnectTimer = setTimeout(connect, delayMs);
      };

      ws.onerror = () => {
        if (!openedThisAttempt) {
          setIsPollingFallback(true);
        }
        if (ws.readyState === WebSocket.OPEN) {
          ws.close();
        }
      };
    };

    // Defer socket creation by one tick so React Strict Mode cleanup cancels without noisy errors
    const initTimer = setTimeout(connect, 0);

    return () => {
      isDisposed = true;
      clearTimeout(initTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      for (const timer of Object.values(activeTypingTimers)) {
        clearTimeout(timer);
      }
      setSocketSender(null);
      setConnectionStatus("disconnected");
      setIsPollingFallback(false);
      if (socketRef.current) {
        if (socketRef.current.readyState === WebSocket.OPEN) {
          socketRef.current.close();
        }
        socketRef.current = null;
      }
    };
  }, [
    projectId,
    accessToken,
    currentUser?.id,
    queryClient,
    setConnectionStatus,
    setOnlineUsers,
    setUserTyping,
    setSocketSender,
  ]);

  // Graceful 5-second background polling fallback when persistent WebSockets are unavailable
  useEffect(() => {
    if (!projectId || !accessToken || !isPollingFallback) {
      return;
    }

    const pollActiveQueries = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      void queryClient.invalidateQueries({
        queryKey: ["project-tasks", projectId],
        refetchType: "active",
      });
      void queryClient.invalidateQueries({
        queryKey: ["project-messages", projectId],
        refetchType: "active",
      });
    };

    const intervalId = setInterval(pollActiveQueries, POLLING_FALLBACK_INTERVAL_MS);
    return () => {
      clearInterval(intervalId);
    };
  }, [projectId, accessToken, isPollingFallback, queryClient]);
}
