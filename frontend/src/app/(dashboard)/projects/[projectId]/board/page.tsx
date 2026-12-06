"use client";

import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bot,
  Bug,
  GitPullRequest,
  MessageSquare,
  Plus,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  PriorityBadge,
  TASK_STATUS_COLUMNS,
  TaskTypeIcon,
} from "@/components/workspace/task-badges";
import { extractApiError } from "@/lib/api";
import {
  fetchProject,
  fetchProjectTasks,
  fetchTeamMembers,
  updateTask,
} from "@/lib/workspace-api";
import { cn } from "@/lib/utils";
import { useUIStore } from "@/store/use-ui-store";
import type { TaskOut, TaskStatus } from "@/types/workspace";

const AISprintHealthCard = dynamic(
  () =>
    import("@/components/ai/ai-sprint-health-card").then(
      (m) => m.AISprintHealthCard
    ),
  { ssr: false }
);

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

function TaskCardContent({
  task,
  isDragging = false,
}: {
  task: TaskOut;
  isDragging?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-lg border border-zinc-800 bg-zinc-900 p-3 shadow-sm transition-colors hover:border-zinc-700",
        isDragging && "border-primary/60 shadow-xl ring-1 ring-primary/40"
      )}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <TaskTypeIcon type={task.type} className="h-3.5 w-3.5" />
          <span className="font-mono text-[11px] text-zinc-400">
            {task.task_key}
          </span>
        </div>
        <PriorityBadge priority={task.priority} />
      </div>

      <p className="line-clamp-2 text-xs font-medium leading-relaxed text-zinc-100">
        {task.title}
      </p>

      <div className="mt-3 flex items-center justify-between">
        <div className="flex items-center gap-2 text-zinc-500">
          {task.comment_count > 0 ? (
            <span className="flex items-center gap-1 font-mono text-[10px]">
              <MessageSquare className="h-3 w-3" />
              {task.comment_count}
            </span>
          ) : null}
          {task.linked_pr_url ? (
            <GitPullRequest className="h-3 w-3 text-emerald-400" />
          ) : null}
        </div>

        {task.assignee ? (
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
        ) : (
          <span className="font-mono text-[10px] text-zinc-600">Unassigned</span>
        )}
      </div>
    </div>
  );
}

function DraggableTaskCard({
  task,
  onSelect,
}: {
  task: TaskOut;
  onSelect: (task: TaskOut) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({
      id: task.id,
      data: { task },
    });

  const style = transform
    ? { transform: CSS.Translate.toString(transform) }
    : undefined;

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      onClick={() => onSelect(task)}
      className={cn("cursor-grab active:cursor-grabbing", isDragging && "opacity-40")}
    >
      <TaskCardContent task={task} />
    </div>
  );
}

function KanbanColumn({
  status,
  label,
  accent,
  tasks,
  onSelectTask,
  onQuickAdd,
}: {
  status: TaskStatus;
  label: string;
  accent: string;
  tasks: TaskOut[];
  onSelectTask: (task: TaskOut) => void;
  onQuickAdd: (status: TaskStatus) => void;
}) {
  const { isOver, setNodeRef } = useDroppable({ id: status });

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex min-h-[540px] w-72 shrink-0 flex-col rounded-lg border border-zinc-800/90 bg-zinc-950/70 p-3 transition-colors",
        isOver && "border-primary/60 bg-zinc-900/60"
      )}
    >
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className={cn("text-xs font-semibold", accent)}>{label}</span>
          <Badge
            variant="secondary"
            className="bg-zinc-900 px-1.5 py-0 font-mono text-[10px] text-zinc-400"
          >
            {tasks.length}
          </Badge>
        </div>
        <button
          type="button"
          onClick={() => onQuickAdd(status)}
          className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
          title={`Add task to ${label}`}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex flex-1 flex-col gap-2.5">
        {tasks.map((task) => (
          <DraggableTaskCard
            key={task.id}
            task={task}
            onSelect={onSelectTask}
          />
        ))}
      </div>
    </div>
  );
}

function ProjectBoardContent() {
  const { projectId } = useParams<{ projectId: string }>();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const globalSearch = useUIStore((s) => s.globalSearch);

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [activeDragTask, setActiveDragTask] = useState<TaskOut | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createDefaultStatus, setCreateDefaultStatus] =
    useState<TaskStatus>("TODO");
  const [showSprintAI, setShowSprintAI] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    })
  );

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

  const tasksQueryKey = useMemo(
    () => ["project-tasks", projectId, { search: globalSearch.trim() }],
    [projectId, globalSearch]
  );

  const tasksQuery = useQuery({
    queryKey: tasksQueryKey,
    queryFn: () =>
      fetchProjectTasks(projectId, {
        search: globalSearch.trim() || undefined,
      }),
    enabled: Boolean(projectId),
  });

  const moveMutation = useMutation({
    mutationFn: ({ taskId, status }: { taskId: string; status: TaskStatus }) =>
      updateTask(taskId, { status }),
    onMutate: async ({ taskId, status }) => {
      await queryClient.cancelQueries({ queryKey: ["project-tasks", projectId] });
      const previous = queryClient.getQueryData<TaskOut[]>(tasksQueryKey);
      queryClient.setQueryData<TaskOut[]>(tasksQueryKey, (old) =>
        old
          ? old.map((t) => (t.id === taskId ? { ...t, status } : t))
          : old
      );
      return { previous };
    },
    onError: (err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(tasksQueryKey, context.previous);
      }
      toast.error(extractApiError(err, "Failed to move task"));
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["project-tasks", projectId] });
    },
  });

  const tasks = useMemo(() => tasksQuery.data ?? [], [tasksQuery.data]);
  const taskKeyParam = searchParams.get("taskKey");

  useEffect(() => {
    if (!taskKeyParam || tasks.length === 0) return;
    const match = tasks.find(
      (t) => t.task_key.toUpperCase() === taskKeyParam.toUpperCase()
    );
    if (match) {
      setSelectedTaskId(match.id);
    }
  }, [taskKeyParam, tasks]);

  const selectedTask = tasks.find((t) => t.id === selectedTaskId) ?? null;

  const groupedByStatus = useMemo(() => {
    const groups: Record<TaskStatus, TaskOut[]> = {
      BACKLOG: [],
      TODO: [],
      IN_PROGRESS: [],
      IN_REVIEW: [],
      DONE: [],
    };
    for (const task of tasks) {
      groups[task.status].push(task);
    }
    return groups;
  }, [tasks]);

  const handleDragStart = (event: DragStartEvent) => {
    const dragged = tasks.find((t) => t.id === String(event.active.id)) ?? null;
    setActiveDragTask(dragged);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDragTask(null);
    const { active, over } = event;
    if (!over) return;

    const targetStatus = over.id as TaskStatus;
    const taskId = String(active.id);
    const task = tasks.find((t) => t.id === taskId);
    if (!task || task.status === targetStatus) return;

    moveMutation.mutate({ taskId, status: targetStatus });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold tracking-tight">
              {projectQuery.data?.name ?? "Kanban Board"}
            </h1>
            {projectQuery.data ? (
              <Badge variant="outline" className="font-mono text-[11px]">
                {projectQuery.data.key}
              </Badge>
            ) : null}
          </div>
          <p className="mt-0.5 text-xs text-zinc-400">
            Drag tasks across workflow columns or click any card to inspect &amp;
            comment.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={showSprintAI ? "secondary" : "outline"}
            className="border-zinc-800 bg-zinc-900"
            onClick={() => setShowSprintAI((prev) => !prev)}
          >
            <Bot className="h-3.5 w-3.5 text-primary" />
            AI Sprint Health
          </Button>
          <Button
            asChild
            size="sm"
            variant="outline"
            className="border-zinc-800 bg-zinc-900"
          >
            <Link href={`/projects/${projectId}/issues`}>
              <Bug className="h-3.5 w-3.5 text-red-400" />
              Issues &amp; Bugs
            </Link>
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setCreateDefaultStatus("TODO");
              setCreateOpen(true);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            New Task
          </Button>
        </div>
      </div>

      {showSprintAI ? <AISprintHealthCard projectId={projectId} /> : null}

      <DndContext
        sensors={sensors}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        <div className="flex gap-4 overflow-x-auto pb-4">
          {TASK_STATUS_COLUMNS.map((col) => (
            <KanbanColumn
              key={col.value}
              status={col.value}
              label={col.label}
              accent={col.accent}
              tasks={groupedByStatus[col.value]}
              onSelectTask={(task) => setSelectedTaskId(task.id)}
              onQuickAdd={(status) => {
                setCreateDefaultStatus(status);
                setCreateOpen(true);
              }}
            />
          ))}
        </div>

        <DragOverlay>
          {activeDragTask ? (
            <div className="w-72 rotate-1">
              <TaskCardContent task={activeDragTask} isDragging />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      <CreateTaskModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        projectId={projectId}
        members={membersQuery.data ?? []}
        defaultStatus={createDefaultStatus}
      />

      <TaskDetailDrawer
        task={selectedTask}
        members={membersQuery.data ?? []}
        onClose={() => setSelectedTaskId(null)}
      />
    </div>
  );
}

export default function ProjectBoardPage() {
  return (
    <Suspense
      fallback={
        <p className="font-mono text-xs text-zinc-500">Loading board...</p>
      }
    >
      <ProjectBoardContent />
    </Suspense>
  );
}
