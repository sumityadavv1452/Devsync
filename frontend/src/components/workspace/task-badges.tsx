import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bug,
  CheckCircle2,
  Circle,
  CircleDashed,
  Clock,
  Eye,
  Minus,
  Sparkles,
  Wrench,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { TaskPriority, TaskStatus, TaskType } from "@/types/workspace";

export const TASK_STATUS_COLUMNS: {
  value: TaskStatus;
  label: string;
  accent: string;
}[] = [
  { value: "BACKLOG", label: "Backlog", accent: "text-zinc-400" },
  { value: "TODO", label: "Todo", accent: "text-sky-400" },
  { value: "IN_PROGRESS", label: "In Progress", accent: "text-amber-400" },
  { value: "IN_REVIEW", label: "In Review", accent: "text-violet-400" },
  { value: "DONE", label: "Done", accent: "text-emerald-400" },
];

export const TASK_TYPE_OPTIONS: { value: TaskType; label: string }[] = [
  { value: "FEATURE", label: "Feature" },
  { value: "BUG", label: "Bug" },
  { value: "CHORE", label: "Chore" },
];

export const TASK_PRIORITY_OPTIONS: { value: TaskPriority; label: string }[] = [
  { value: "LOW", label: "Low" },
  { value: "MEDIUM", label: "Medium" },
  { value: "HIGH", label: "High" },
  { value: "CRITICAL", label: "Critical" },
];

export function TaskTypeIcon({
  type,
  className = "h-3.5 w-3.5",
}: {
  type: TaskType;
  className?: string;
}) {
  if (type === "BUG") {
    return <Bug className={`${className} text-red-400`} />;
  }
  if (type === "CHORE") {
    return <Wrench className={`${className} text-zinc-400`} />;
  }
  return <Sparkles className={`${className} text-indigo-400`} />;
}

export function TaskStatusIcon({
  status,
  className = "h-3.5 w-3.5",
}: {
  status: TaskStatus;
  className?: string;
}) {
  switch (status) {
    case "BACKLOG":
      return <CircleDashed className={`${className} text-zinc-500`} />;
    case "TODO":
      return <Circle className={`${className} text-sky-400`} />;
    case "IN_PROGRESS":
      return <Clock className={`${className} text-amber-400`} />;
    case "IN_REVIEW":
      return <Eye className={`${className} text-violet-400`} />;
    case "DONE":
      return <CheckCircle2 className={`${className} text-emerald-400`} />;
  }
}

export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  switch (priority) {
    case "CRITICAL":
      return (
        <Badge className="gap-1 border-red-500/30 bg-red-500/15 px-1.5 py-0 text-[10px] text-red-300">
          <AlertCircle className="h-2.5 w-2.5" />
          Critical
        </Badge>
      );
    case "HIGH":
      return (
        <Badge className="gap-1 border-amber-500/30 bg-amber-500/15 px-1.5 py-0 text-[10px] text-amber-300">
          <ArrowUp className="h-2.5 w-2.5" />
          High
        </Badge>
      );
    case "MEDIUM":
      return (
        <Badge className="gap-1 border-sky-500/30 bg-sky-500/15 px-1.5 py-0 text-[10px] text-sky-300">
          <Minus className="h-2.5 w-2.5" />
          Medium
        </Badge>
      );
    case "LOW":
      return (
        <Badge className="gap-1 border-zinc-700 bg-zinc-800 px-1.5 py-0 text-[10px] text-zinc-400">
          <ArrowDown className="h-2.5 w-2.5" />
          Low
        </Badge>
      );
  }
}

export function StatusBadge({ status }: { status: TaskStatus }) {
  const label =
    TASK_STATUS_COLUMNS.find((col) => col.value === status)?.label ?? status;
  return (
    <Badge
      variant="outline"
      className="gap-1.5 border-zinc-800 bg-zinc-950 font-mono text-[11px] text-zinc-200"
    >
      <TaskStatusIcon status={status} className="h-3 w-3" />
      {label}
    </Badge>
  );
}

export function TypeBadge({ type }: { type: TaskType }) {
  const styles: Record<TaskType, string> = {
    BUG: "border-red-500/30 bg-red-500/10 text-red-300",
    FEATURE: "border-indigo-500/30 bg-indigo-500/10 text-indigo-300",
    CHORE: "border-zinc-700 bg-zinc-800/80 text-zinc-300",
  };
  return (
    <Badge className={`gap-1 px-1.5 py-0 text-[10px] ${styles[type]}`}>
      {type === "BUG" ? <AlertTriangle className="h-2.5 w-2.5" /> : null}
      {type}
    </Badge>
  );
}
