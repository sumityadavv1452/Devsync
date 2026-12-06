"use client";

import { useQuery } from "@tanstack/react-query";
import {
  Bug,
  GitPullRequest,
  KanbanSquare,
  MessageSquare,
  Plus,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  PriorityBadge,
  StatusBadge,
  TASK_PRIORITY_OPTIONS,
  TASK_STATUS_COLUMNS,
  TASK_TYPE_OPTIONS,
  TaskTypeIcon,
  TypeBadge,
} from "@/components/workspace/task-badges";
import {
  fetchProject,
  fetchProjectTasks,
  fetchTeamMembers,
} from "@/lib/workspace-api";
import { useUIStore } from "@/store/use-ui-store";
import type { TaskPriority, TaskStatus, TaskType } from "@/types/workspace";

const TaskDetailDrawer = dynamic(
  () =>
    import("@/components/workspace/task-detail-drawer").then(
      (m) => m.TaskDetailDrawer
    ),
  { ssr: false }
);

const CreateTaskModal = dynamic(
  () =>
    import("@/components/workspace/workspace-modals").then(
      (m) => m.CreateTaskModal
    ),
  { ssr: false }
);

const ReportBugModal = dynamic(
  () =>
    import("@/components/workspace/workspace-modals").then(
      (m) => m.ReportBugModal
    ),
  { ssr: false }
);

const filterSelectClassName =
  "h-8 rounded-md border border-zinc-800 bg-zinc-900 px-2.5 text-xs text-zinc-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

export default function ProjectIssuesPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const globalSearch = useUIStore((s) => s.globalSearch);

  const [typeFilter, setTypeFilter] = useState<TaskType | "">("");
  const [statusFilter, setStatusFilter] = useState<TaskStatus | "">("");
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | "">("");
  const [assigneeFilter, setAssigneeFilter] = useState<string>("");
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [reportBugOpen, setReportBugOpen] = useState(false);
  const [createTaskOpen, setCreateTaskOpen] = useState(false);

  const projectQuery = useQuery({
    queryKey: ["project", projectId],
    queryFn: () => fetchProject(projectId),
    enabled: Boolean(projectId),
  });

  const membersQuery = useQuery({
    queryKey: ["team-members", projectQuery.data?.team_id],
    queryFn: () => fetchTeamMembers(projectQuery.data!.team_id),
    enabled: Boolean(projectQuery.data?.team_id),
  });

  const tasksQuery = useQuery({
    queryKey: [
      "project-tasks",
      projectId,
      {
        type: typeFilter || undefined,
        status: statusFilter || undefined,
        priority: priorityFilter || undefined,
        assignee_id: assigneeFilter || undefined,
        search: globalSearch.trim() || undefined,
      },
    ],
    queryFn: () =>
      fetchProjectTasks(projectId, {
        type: typeFilter || undefined,
        status: statusFilter || undefined,
        priority: priorityFilter || undefined,
        assignee_id: assigneeFilter || undefined,
        search: globalSearch.trim() || undefined,
      }),
    enabled: Boolean(projectId),
  });

  const tasks = tasksQuery.data ?? [];
  const members = membersQuery.data ?? [];
  const selectedTask = tasks.find((t) => t.id === selectedTaskId) ?? null;

  const clearFilters = () => {
    setTypeFilter("");
    setStatusFilter("");
    setPriorityFilter("");
    setAssigneeFilter("");
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold tracking-tight">
              Issues &amp; Bug Tracker
            </h1>
            {projectQuery.data ? (
              <Badge variant="outline" className="font-mono text-[11px]">
                {projectQuery.data.key}
              </Badge>
            ) : null}
          </div>
          <p className="mt-0.5 text-xs text-zinc-400">
            Filter bugs, critical priorities, and tasks or submit structured
            reproduction reports.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            asChild
            size="sm"
            variant="outline"
            className="border-zinc-800 bg-zinc-900"
          >
            <Link href={`/projects/${projectId}/board`}>
              <KanbanSquare className="h-3.5 w-3.5" />
              Kanban Board
            </Link>
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="border-zinc-800 bg-zinc-900"
            onClick={() => setCreateTaskOpen(true)}
          >
            <Plus className="h-3.5 w-3.5" />
            New Task
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => setReportBugOpen(true)}
          >
            <Bug className="h-3.5 w-3.5" />
            Report Bug
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
        <Button
          size="sm"
          variant={typeFilter === "BUG" ? "secondary" : "ghost"}
          className="h-8 text-xs"
          onClick={() => setTypeFilter(typeFilter === "BUG" ? "" : "BUG")}
        >
          <Bug className="h-3.5 w-3.5 text-red-400" />
          Bugs Only
        </Button>

        <Button
          size="sm"
          variant={priorityFilter === "CRITICAL" ? "secondary" : "ghost"}
          className="h-8 text-xs"
          onClick={() =>
            setPriorityFilter(
              priorityFilter === "CRITICAL" ? "" : "CRITICAL"
            )
          }
        >
          Critical Priority
        </Button>

        <div className="h-5 w-px bg-zinc-800" />

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as TaskType | "")}
          className={filterSelectClassName}
          aria-label="Filter by type"
        >
          <option value="">All Types</option>
          {TASK_TYPE_OPTIONS.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as TaskStatus | "")}
          className={filterSelectClassName}
          aria-label="Filter by status"
        >
          <option value="">All Statuses</option>
          {TASK_STATUS_COLUMNS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>

        <select
          value={priorityFilter}
          onChange={(e) =>
            setPriorityFilter(e.target.value as TaskPriority | "")
          }
          className={filterSelectClassName}
          aria-label="Filter by priority"
        >
          <option value="">All Priorities</option>
          {TASK_PRIORITY_OPTIONS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>

        <select
          value={assigneeFilter}
          onChange={(e) => setAssigneeFilter(e.target.value)}
          className={filterSelectClassName}
          aria-label="Filter by assignee"
        >
          <option value="">All Assignees</option>
          {members.map((m) => (
            <option key={m.user_id} value={m.user_id}>
              {m.user.username}
            </option>
          ))}
        </select>

        {typeFilter || statusFilter || priorityFilter || assigneeFilter ? (
          <Button
            size="sm"
            variant="ghost"
            className="h-8 text-xs text-zinc-400"
            onClick={clearFilters}
          >
            Reset
          </Button>
        ) : null}
      </div>

      <div className="overflow-x-auto rounded-lg border border-zinc-800 bg-zinc-900/70">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-zinc-800 bg-zinc-950/70 font-mono text-[11px] uppercase text-zinc-500">
              <th className="px-4 py-3">Key</th>
              <th className="px-4 py-3">Title</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Priority</th>
              <th className="px-4 py-3">Assignee</th>
              <th className="px-4 py-3 text-right">Activity</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/80">
            {tasksQuery.isLoading ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-4 py-8 text-center font-mono text-zinc-500"
                >
                  Loading issues...
                </td>
              </tr>
            ) : tasks.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-4 py-10 text-center text-zinc-400"
                >
                  No matching tasks or bug reports found.
                </td>
              </tr>
            ) : (
              tasks.map((task) => (
                <tr
                  key={task.id}
                  onClick={() => setSelectedTaskId(task.id)}
                  className="cursor-pointer transition-colors hover:bg-zinc-800/50"
                >
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-zinc-400">
                    <div className="flex items-center gap-2">
                      <TaskTypeIcon type={task.type} />
                      <span>{task.task_key}</span>
                    </div>
                  </td>
                  <td className="max-w-md px-4 py-3 font-medium text-zinc-100">
                    <span className="line-clamp-1">{task.title}</span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <TypeBadge type={task.type} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <StatusBadge status={task.status} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <PriorityBadge priority={task.priority} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    {task.assignee ? (
                      <div className="flex items-center gap-2">
                        <Avatar className="h-5 w-5 border-zinc-700">
                          {task.assignee.avatar_url ? (
                            <AvatarImage
                              src={task.assignee.avatar_url}
                              alt={task.assignee.username}
                            />
                          ) : null}
                          <AvatarFallback className="text-[9px]">
                            {task.assignee.username.slice(0, 2).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <span className="text-zinc-300">
                          {task.assignee.username}
                        </span>
                      </div>
                    ) : (
                      <span className="text-zinc-600">Unassigned</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-zinc-400">
                    <div className="inline-flex items-center gap-2">
                      {task.linked_pr_url ? (
                        <GitPullRequest className="h-3.5 w-3.5 text-emerald-400" />
                      ) : null}
                      {task.comment_count > 0 ? (
                        <span className="inline-flex items-center gap-1">
                          <MessageSquare className="h-3 w-3" />
                          {task.comment_count}
                        </span>
                      ) : (
                        <span>—</span>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <ReportBugModal
        open={reportBugOpen}
        onOpenChange={setReportBugOpen}
        projectId={projectId}
        members={members}
      />

      <CreateTaskModal
        open={createTaskOpen}
        onOpenChange={setCreateTaskOpen}
        projectId={projectId}
        members={members}
      />

      <TaskDetailDrawer
        task={selectedTask}
        members={members}
        onClose={() => setSelectedTaskId(null)}
      />
    </div>
  );
}
