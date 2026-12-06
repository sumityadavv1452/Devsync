"use client";

import { useQuery } from "@tanstack/react-query";
import { Loader2, Send, Wifi, WifiOff } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fetchProjectMessages } from "@/lib/realtime-api";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/use-auth-store";
import { useRealtimeStore } from "@/store/use-realtime-store";
import type { MessageOut } from "@/types/realtime";

const TASK_REF_REGEX = /(#[A-Z]{2,16}-\d+\b)/g;

function MessageContentWithTaskLinks({
  content,
  projectId,
}: {
  content: string;
  projectId: string;
}) {
  const parts = content.split(TASK_REF_REGEX);
  return (
    <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-zinc-200">
      {parts.map((part, idx) => {
        if (/^#[A-Z]{2,16}-\d+$/.test(part)) {
          const taskKey = part.slice(1);
          return (
            <Link
              key={idx}
              href={`/projects/${projectId}/board?taskKey=${encodeURIComponent(taskKey)}`}
              className="mx-0.5 inline-flex items-center rounded border border-primary/40 bg-primary/15 px-1.5 py-0 font-mono text-[11px] font-medium text-primary hover:bg-primary/25"
            >
              {part}
            </Link>
          );
        }
        return <span key={idx}>{part}</span>;
      })}
    </p>
  );
}

export function TeamChatPanel({
  projectId,
  className,
}: {
  projectId: string;
  className?: string;
}) {
  const currentUser = useAuthStore((s) => s.user);
  const {
    connectionStatus,
    onlineUsersByProject,
    typingUsersByProject,
    sendChatMessage,
    sendTypingIndicator,
  } = useRealtimeStore();

  const [draft, setDraft] = useState("");
  const [olderMessages, setOlderMessages] = useState<MessageOut[]>([]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const lastLatestIdRef = useRef<string | null>(null);
  const paginationProjectRef = useRef<string | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const messagesQuery = useQuery({
    queryKey: ["project-messages", projectId],
    queryFn: () => fetchProjectMessages(projectId, 50),
    enabled: Boolean(projectId),
  });

  useEffect(() => {
    setOlderMessages([]);
    setNextBefore(null);
    setHasMoreOlder(false);
    lastLatestIdRef.current = null;
    paginationProjectRef.current = null;
  }, [projectId]);

  useEffect(() => {
    if (
      messagesQuery.data &&
      paginationProjectRef.current !== projectId
    ) {
      paginationProjectRef.current = projectId;
      setHasMoreOlder(messagesQuery.data.has_more);
      setNextBefore(messagesQuery.data.next_before);
    }
  }, [messagesQuery.data, projectId]);

  const allMessages = useMemo(() => {
    const latest = messagesQuery.data?.items ?? [];
    const merged = [...olderMessages, ...latest];
    const seen = new Set<string>();
    return merged.filter((m) => {
      if (seen.has(m.id)) return false;
      seen.add(m.id);
      return true;
    });
  }, [olderMessages, messagesQuery.data?.items]);

  const latestMessageId = allMessages[allMessages.length - 1]?.id ?? null;

  useEffect(() => {
    if (latestMessageId && latestMessageId !== lastLatestIdRef.current) {
      lastLatestIdRef.current = latestMessageId;
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [latestMessageId]);

  const onlineUsers = onlineUsersByProject[projectId] ?? [];
  const typingUsers = (typingUsersByProject[projectId] ?? []).filter(
    (u) => u.user_id !== currentUser?.id
  );

  const handleLoadOlder = async () => {
    if (!nextBefore || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await fetchProjectMessages(projectId, 50, nextBefore);
      setOlderMessages((prev) => [...page.items, ...prev]);
      setHasMoreOlder(page.has_more);
      setNextBefore(page.next_before);
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleDraftChange = (value: string) => {
    setDraft(value);
    sendTypingIndicator(true);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      sendTypingIndicator(false);
    }, 1500);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    sendChatMessage(draft);
    setDraft("");
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    sendTypingIndicator(false);
  };

  return (
    <div
      className={cn(
        "flex h-full flex-col rounded-lg border border-zinc-800 bg-zinc-900/90",
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-zinc-100">
            Team Chat
          </span>
          <Badge
            variant={connectionStatus === "connected" ? "success" : "secondary"}
            className="gap-1 font-mono text-[10px]"
          >
            {connectionStatus === "connected" ? (
              <Wifi className="h-2.5 w-2.5" />
            ) : (
              <WifiOff className="h-2.5 w-2.5" />
            )}
            {connectionStatus}
          </Badge>
        </div>

        <div className="flex items-center gap-1.5">
          {onlineUsers.map((u) => (
            <div
              key={u.id}
              className="relative"
              title={`${u.username} (online)`}
            >
              <Avatar className="h-6 w-6 border-zinc-700">
                {u.avatar_url ? (
                  <AvatarImage src={u.avatar_url} alt={u.username} />
                ) : null}
                <AvatarFallback className="text-[9px]">
                  {u.username.slice(0, 2).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-zinc-900 bg-emerald-400" />
            </div>
          ))}
          <span className="ml-1 font-mono text-[10px] text-zinc-400">
            {onlineUsers.length} online
          </span>
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {hasMoreOlder ? (
          <div className="flex justify-center">
            <Button
              size="sm"
              variant="outline"
              onClick={handleLoadOlder}
              disabled={loadingOlder}
              className="h-7 border-zinc-800 bg-zinc-950 text-[11px]"
            >
              {loadingOlder ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                "Load older messages"
              )}
            </Button>
          </div>
        ) : null}

        {messagesQuery.isLoading ? (
          <p className="font-mono text-xs text-zinc-500">
            Loading chat history...
          </p>
        ) : allMessages.length === 0 ? (
          <p className="py-8 text-center text-xs text-zinc-500">
            No messages yet. Mention a teammate with{" "}
            <code className="font-mono text-zinc-300">@username</code> or link a
            task with <code className="font-mono text-zinc-300">#DEV-1</code>.
          </p>
        ) : (
          allMessages.map((msg) => {
            const isSelf = msg.sender_id === currentUser?.id;
            return (
              <div
                key={msg.id}
                className={cn(
                  "flex gap-2.5",
                  isSelf ? "flex-row-reverse text-right" : "flex-row"
                )}
              >
                <Avatar className="mt-0.5 h-7 w-7 shrink-0 border-zinc-700">
                  {msg.sender.avatar_url ? (
                    <AvatarImage
                      src={msg.sender.avatar_url}
                      alt={msg.sender.username}
                    />
                  ) : null}
                  <AvatarFallback className="text-[10px]">
                    {msg.sender.username.slice(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div
                  className={cn(
                    "max-w-[78%] rounded-lg border px-3 py-2 text-left",
                    isSelf
                      ? "border-primary/30 bg-primary/10"
                      : "border-zinc-800 bg-zinc-950/80"
                  )}
                >
                  <div className="mb-1 flex items-center justify-between gap-3">
                    <span className="text-[11px] font-semibold text-zinc-200">
                      {msg.sender.username}
                    </span>
                    <span className="font-mono text-[10px] text-zinc-500">
                      {new Date(msg.created_at).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                  <MessageContentWithTaskLinks
                    content={msg.content}
                    projectId={projectId}
                  />
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      <div className="border-t border-zinc-800 p-3">
        {typingUsers.length > 0 ? (
          <p className="mb-1.5 font-mono text-[10px] text-zinc-400">
            {typingUsers.map((u) => u.username).join(", ")}{" "}
            {typingUsers.length === 1 ? "is" : "are"} typing...
          </p>
        ) : null}
        <form onSubmit={handleSubmit} className="flex gap-2">
          <Input
            value={draft}
            onChange={(e) => handleDraftChange(e.target.value)}
            placeholder="Message team... (use #KEY-1 or @username)"
            className="border-zinc-800 bg-zinc-950 text-xs"
            disabled={connectionStatus !== "connected"}
          />
          <Button
            type="submit"
            size="sm"
            disabled={!draft.trim() || connectionStatus !== "connected"}
          >
            <Send className="h-3.5 w-3.5" />
          </Button>
        </form>
      </div>
    </div>
  );
}
