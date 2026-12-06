"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GitPullRequest, Loader2, MessageSquare, Send, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  TASK_PRIORITY_OPTIONS,
  TASK_STATUS_COLUMNS,
  TASK_TYPE_OPTIONS,
  TaskTypeIcon,
} from "@/components/workspace/task-badges";
import { extractApiError } from "@/lib/api";
import {
  createTaskComment,
  fetchTaskComments,
  updateTask,
} from "@/lib/workspace-api";
import type {
  TaskOut,
  TaskPriority,
  TaskStatus,
  TaskType,
  TaskUpdatePayload,
  TeamMemberOut,
} from "@/types/workspace";

const selectClassName =
  "flex h-9 w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-1 text-xs text-zinc-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

export function TaskDetailDrawer({
  task,
  members,
  onClose,
}: {
  task: TaskOut | null;
  members: TeamMemberOut[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [linkedPrUrl, setLinkedPrUrl] = useState("");
  const [commentText, setCommentText] = useState("");

  useEffect(() => {
    if (task) {
      setTitle(task.title);
      setDescription(task.description ?? "");
      setLinkedPrUrl(task.linked_pr_url ?? "");
    }
  }, [task]);

  const commentsQuery = useQuery({
    queryKey: ["task-comments", task?.id],
    queryFn: () => fetchTaskComments(task!.id),
    enabled: Boolean(task?.id),
  });

  const updateMutation = useMutation({
    mutationFn: (payload: TaskUpdatePayload) => updateTask(task!.id, payload),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({
        queryKey: ["project-tasks", updated.project_id],
      });
      toast.success(`Updated ${updated.task_key}`);
    },
    onError: (err) => toast.error(extractApiError(err, "Failed to update task")),
  });

  const commentMutation = useMutation({
    mutationFn: (content: string) => createTaskComment(task!.id, content),
    onSuccess: () => {
      setCommentText("");
      queryClient.invalidateQueries({ queryKey: ["task-comments", task?.id] });
      queryClient.invalidateQueries({
        queryKey: ["project-tasks", task?.project_id],
      });
    },
    onError: (err) =>
      toast.error(extractApiError(err, "Failed to post comment")),
  });

  if (!task) return null;

  const handleSaveDetails = (e: FormEvent) => {
    e.preventDefault();
    updateMutation.mutate({
      title: title.trim() || task.title,
      description: description.trim() || null,
      linked_pr_url: linkedPrUrl.trim() || null,
    });
  };

  const handleAddComment = (e: FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    commentMutation.mutate(commentText.trim());
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-[1px]">
      <div
        className="flex-1"
        onClick={onClose}
        role="button"
        tabIndex={-1}
        aria-label="Close drawer backdrop"
      />
      <aside className="flex h-full w-full max-w-xl flex-col border-l border-zinc-800 bg-zinc-900 text-zinc-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <TaskTypeIcon type={task.type} className="h-4 w-4" />
            <Badge
              variant="outline"
              className="border-zinc-700 bg-zinc-950 font-mono text-xs"
            >
              {task.task_key}
            </Badge>
            <span className="text-xs text-zinc-500">
              Reported by {task.reporter.username}
            </span>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close task drawer"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="space-y-1">
              <Label className="text-[11px] text-zinc-400">Status</Label>
              <select
                value={task.status}
                onChange={(e) =>
                  updateMutation.mutate({
                    status: e.target.value as TaskStatus,
                  })
                }
                className={selectClassName}
              >
                {TASK_STATUS_COLUMNS.map((col) => (
                  <option key={col.value} value={col.value}>
                    {col.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <Label className="text-[11px] text-zinc-400">Priority</Label>
              <select
                value={task.priority}
                onChange={(e) =>
                  updateMutation.mutate({
                    priority: e.target.value as TaskPriority,
                  })
                }
                className={selectClassName}
              >
                {TASK_PRIORITY_OPTIONS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <Label className="text-[11px] text-zinc-400">Type</Label>
              <select
                value={task.type}
                onChange={(e) =>
                  updateMutation.mutate({
                    type: e.target.value as TaskType,
                  })
                }
                className={selectClassName}
              >
                {TASK_TYPE_OPTIONS.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <Label className="text-[11px] text-zinc-400">Assignee</Label>
              <select
                value={task.assignee_id ?? ""}
                onChange={(e) =>
                  updateMutation.mutate({
                    assignee_id: e.target.value || null,
                  })
                }
                className={selectClassName}
              >
                <option value="">Unassigned</option>
                {members.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.user.username}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <form onSubmit={handleSaveDetails} className="space-y-3.5">
            <div className="space-y-1.5">
              <Label htmlFor="drawer-title">Title</Label>
              <Input
                id="drawer-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="border-zinc-800 bg-zinc-950 font-medium"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="drawer-description">Description</Label>
              <textarea
                id="drawer-description"
                rows={6}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Add implementation details, reproduction steps, or acceptance criteria..."
                className="flex w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
            </div>

            <div className="space-y-1.5">
              <Label
                htmlFor="drawer-pr"
                className="flex items-center gap-1.5 text-xs"
              >
                <GitPullRequest className="h-3.5 w-3.5 text-zinc-400" />
                Linked Pull Request URL
              </Label>
              <Input
                id="drawer-pr"
                placeholder="https://github.com/org/repo/pull/42"
                value={linkedPrUrl}
                onChange={(e) => setLinkedPrUrl(e.target.value)}
                className="border-zinc-800 bg-zinc-950 font-mono text-xs"
              />
            </div>

            <div className="flex justify-end">
              <Button
                type="submit"
                size="sm"
                disabled={updateMutation.isPending}
              >
                {updateMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : null}
                Save Changes
              </Button>
            </div>
          </form>

          <div className="border-t border-zinc-800 pt-5">
            <h4 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <MessageSquare className="h-3.5 w-3.5" />
              Comments ({commentsQuery.data?.length ?? task.comment_count})
            </h4>

            <div className="space-y-3">
              {commentsQuery.isLoading ? (
                <p className="font-mono text-xs text-zinc-500">
                  Loading comments...
                </p>
              ) : commentsQuery.data && commentsQuery.data.length > 0 ? (
                commentsQuery.data.map((comment) => (
                  <div
                    key={comment.id}
                    className="rounded-md border border-zinc-800 bg-zinc-950/70 p-3"
                  >
                    <div className="mb-1.5 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Avatar className="h-5 w-5 border-zinc-700">
                          {comment.author.avatar_url ? (
                            <AvatarImage
                              src={comment.author.avatar_url}
                              alt={comment.author.username}
                            />
                          ) : null}
                          <AvatarFallback className="text-[10px]">
                            {comment.author.username.slice(0, 2).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <span className="text-xs font-medium text-zinc-200">
                          {comment.author.username}
                        </span>
                      </div>
                      <span className="font-mono text-[10px] text-zinc-500">
                        {new Date(comment.created_at).toLocaleString()}
                      </span>
                    </div>
                    <p className="whitespace-pre-wrap text-xs leading-relaxed text-zinc-300">
                      {comment.content}
                    </p>
                  </div>
                ))
              ) : (
                <p className="text-xs text-zinc-500">
                  No comments yet. Start the discussion below.
                </p>
              )}
            </div>

            <form onSubmit={handleAddComment} className="mt-4 flex gap-2">
              <Input
                placeholder="Write a comment..."
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                className="border-zinc-800 bg-zinc-950 text-xs"
              />
              <Button
                type="submit"
                size="sm"
                disabled={commentMutation.isPending || !commentText.trim()}
              >
                {commentMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
              </Button>
            </form>
          </div>
        </div>
      </aside>
    </div>
  );
}
