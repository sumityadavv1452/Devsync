"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { extractApiError } from "@/lib/api";
import {
  createProject,
  createTask,
  createTeam,
  inviteTeamMember,
} from "@/lib/workspace-api";
import { useAuthStore } from "@/store/use-auth-store";
import { useUIStore } from "@/store/use-ui-store";
import type { UserOut } from "@/types/auth";
import type {
  TaskOut,
  TaskPriority,
  TaskStatus,
  TaskType,
  TeamMemberOut,
  TeamRole,
} from "@/types/workspace";

const selectClassName =
  "flex h-9 w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-1 text-sm text-zinc-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";
const textareaClassName =
  "flex min-h-[84px] w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

type TaskQuerySnapshot = Array<
  [readonly unknown[], TaskOut[] | undefined]
>;

interface TaskFilterKey {
  type?: TaskType;
  status?: TaskStatus;
  priority?: TaskPriority;
  assignee_id?: string;
  search?: string;
}

function buildFallbackReporter(nowIso: string): UserOut {
  return {
    id: "optimistic-user",
    email: "",
    username: "You",
    avatar_url: null,
    github_id: null,
    has_github_connected: false,
    created_at: nowIso,
  };
}

function matchesTaskFilter(task: TaskOut, filter?: TaskFilterKey): boolean {
  if (!filter) return true;
  if (filter.type && task.type !== filter.type) return false;
  if (filter.status && task.status !== filter.status) return false;
  if (filter.priority && task.priority !== filter.priority) return false;
  if (filter.assignee_id && task.assignee_id !== filter.assignee_id) return false;
  if (filter.search) {
    const q = filter.search.toLowerCase();
    const haystack = `${task.title} ${task.description ?? ""} ${task.task_key}`.toLowerCase();
    if (!haystack.includes(q)) return false;
  }
  return true;
}

async function applyOptimisticTaskCreate(
  queryClient: ReturnType<typeof useQueryClient>,
  projectId: string,
  members: TeamMemberOut[],
  draft: {
    title: string;
    description: string | null;
    type: TaskType;
    status: TaskStatus;
    priority: TaskPriority;
    assigneeId: string;
  }
): Promise<TaskQuerySnapshot> {
  await queryClient.cancelQueries({ queryKey: ["project-tasks", projectId] });
  const previousQueries = queryClient.getQueriesData<TaskOut[]>({
    queryKey: ["project-tasks", projectId],
  });

  const nowIso = new Date().toISOString();
  const currentUser = useAuthStore.getState().user ?? buildFallbackReporter(nowIso);
  const assignee = draft.assigneeId
    ? members.find((m) => m.user_id === draft.assigneeId)?.user ?? null
    : null;

  const optimisticTask: TaskOut = {
    id: `optimistic-${Date.now()}`,
    project_id: projectId,
    task_number: 0,
    task_key: "NEW",
    title: draft.title,
    description: draft.description,
    type: draft.type,
    status: draft.status,
    priority: draft.priority,
    assignee_id: draft.assigneeId || null,
    reporter_id: currentUser.id,
    linked_pr_url: null,
    assignee,
    reporter: currentUser,
    comment_count: 0,
    created_at: nowIso,
    updated_at: nowIso,
  };

  for (const [queryKey, existing] of previousQueries) {
    if (!existing) continue;
    const filter = queryKey[2] as TaskFilterKey | undefined;
    if (!matchesTaskFilter(optimisticTask, filter)) continue;
    queryClient.setQueryData<TaskOut[]>(queryKey, [optimisticTask, ...existing]);
  }

  return previousQueries;
}

function rollbackTaskQueries(
  queryClient: ReturnType<typeof useQueryClient>,
  previousQueries?: TaskQuerySnapshot
): void {
  if (!previousQueries) return;
  for (const [queryKey, snapshot] of previousQueries) {
    queryClient.setQueryData(queryKey, snapshot);
  }
}

export function CreateTeamModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const setActiveTeamId = useUIStore((s) => s.setActiveTeamId);
  const setActiveProjectId = useUIStore((s) => s.setActiveProjectId);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");

  const mutation = useMutation({
    mutationFn: createTeam,
    onSuccess: (team) => {
      queryClient.invalidateQueries({ queryKey: ["teams"] });
      setActiveTeamId(team.id);
      setActiveProjectId(null);
      toast.success(`Team "${team.name}" created`);
      setName("");
      setSlug("");
      onOpenChange(false);
    },
    onError: (err) => toast.error(extractApiError(err, "Failed to create team")),
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      toast.error("Team name must be at least 2 characters");
      return;
    }
    mutation.mutate({
      name: name.trim(),
      slug: slug.trim() || undefined,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-zinc-800 bg-zinc-900">
        <DialogHeader>
          <DialogTitle>Create Engineering Team</DialogTitle>
          <DialogDescription>
            Group projects, repositories, and teammates in a shared workspace.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="team-name">Team Name</Label>
            <Input
              id="team-name"
              placeholder="Core Platform"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="border-zinc-800 bg-zinc-950"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="team-slug">Slug (optional)</Label>
            <Input
              id="team-slug"
              placeholder="core-platform"
              value={slug}
              onChange={(e) =>
                setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))
              }
              className="border-zinc-800 bg-zinc-950 font-mono text-xs"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : null}
              Create Team
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function InviteMemberModal({
  open,
  onOpenChange,
  teamId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  teamId: string | null;
}) {
  const queryClient = useQueryClient();
  const [identifier, setIdentifier] = useState("");
  const [role, setRole] = useState<TeamRole>("MEMBER");

  const mutation = useMutation({
    mutationFn: (payload: { identifier: string; role: TeamRole }) => {
      if (!teamId) throw new Error("No active team selected");
      return inviteTeamMember(teamId, payload);
    },
    onSuccess: (member) => {
      queryClient.invalidateQueries({ queryKey: ["team-members", teamId] });
      queryClient.invalidateQueries({ queryKey: ["teams"] });
      toast.success(`Added ${member.user.username} to the team`);
      setIdentifier("");
      setRole("MEMBER");
      onOpenChange(false);
    },
    onError: (err) => toast.error(extractApiError(err, "Failed to invite user")),
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!identifier.trim()) return;
    mutation.mutate({ identifier: identifier.trim(), role });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-zinc-800 bg-zinc-900">
        <DialogHeader>
          <DialogTitle>Invite Teammate</DialogTitle>
          <DialogDescription>
            Add an existing DevSync user by email address or username.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="invite-identifier">Email or Username</Label>
            <Input
              id="invite-identifier"
              placeholder="teammate@company.dev or octocat"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              className="border-zinc-800 bg-zinc-950"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="invite-role">Role</Label>
            <select
              id="invite-role"
              value={role}
              onChange={(e) => setRole(e.target.value as TeamRole)}
              className={selectClassName}
            >
              <option value="MEMBER">Member</option>
              <option value="ADMIN">Admin</option>
            </select>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending || !teamId}>
              {mutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : null}
              Send Invite
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CreateProjectModal({
  open,
  onOpenChange,
  teamId,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  teamId: string | null;
  onCreated?: (projectId: string) => void;
}) {
  const queryClient = useQueryClient();
  const setActiveProjectId = useUIStore((s) => s.setActiveProjectId);
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [description, setDescription] = useState("");
  const [repo, setRepo] = useState("");

  useEffect(() => {
    if (!key && name.trim().length >= 2) {
      const derived = name
        .trim()
        .replace(/[^a-zA-Z0-9]/g, "")
        .slice(0, 4)
        .toUpperCase();
      if (derived) setKey(derived);
    }
  }, [name, key]);

  const mutation = useMutation({
    mutationFn: (payload: {
      name: string;
      key: string;
      description?: string;
      github_repo_full_name?: string;
    }) => {
      if (!teamId) throw new Error("Select or create a team first");
      return createProject(teamId, payload);
    },
    onSuccess: (project) => {
      queryClient.invalidateQueries({ queryKey: ["team-projects", teamId] });
      queryClient.invalidateQueries({ queryKey: ["teams"] });
      setActiveProjectId(project.id);
      toast.success(`Project "${project.name}" (${project.key}) created`);
      setName("");
      setKey("");
      setDescription("");
      setRepo("");
      onOpenChange(false);
      onCreated?.(project.id);
    },
    onError: (err) =>
      toast.error(extractApiError(err, "Failed to create project")),
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !key.trim()) return;
    mutation.mutate({
      name: name.trim(),
      key: key.trim().toUpperCase(),
      description: description.trim() || undefined,
      github_repo_full_name: repo.trim() || undefined,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-zinc-800 bg-zinc-900">
        <DialogHeader>
          <DialogTitle>Create Project</DialogTitle>
          <DialogDescription>
            Create a project board with a short key prefix for tasks and bugs.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2 space-y-1.5">
              <Label htmlFor="project-name">Project Name</Label>
              <Input
                id="project-name"
                placeholder="DevSync API"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="border-zinc-800 bg-zinc-950"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="project-key">Key</Label>
              <Input
                id="project-key"
                placeholder="DEV"
                maxLength={16}
                value={key}
                onChange={(e) =>
                  setKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))
                }
                className="border-zinc-800 bg-zinc-950 font-mono uppercase"
                required
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="project-desc">Description</Label>
            <textarea
              id="project-desc"
              placeholder="Core backend services and webhook pipelines"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={textareaClassName}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="project-repo">GitHub Repo (optional)</Label>
            <Input
              id="project-repo"
              placeholder="owner/repository"
              value={repo}
              onChange={(e) => setRepo(e.target.value)}
              className="border-zinc-800 bg-zinc-950 font-mono text-xs"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending || !teamId}>
              {mutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : null}
              Create Project
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CreateTaskModal({
  open,
  onOpenChange,
  projectId,
  members,
  defaultStatus = "TODO",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  members: TeamMemberOut[];
  defaultStatus?: TaskStatus;
}) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [type, setType] = useState<TaskType>("FEATURE");
  const [status, setStatus] = useState<TaskStatus>(defaultStatus);
  const [priority, setPriority] = useState<TaskPriority>("MEDIUM");
  const [assigneeId, setAssigneeId] = useState("");

  useEffect(() => {
    setStatus(defaultStatus);
  }, [defaultStatus]);

  const mutation = useMutation({
    mutationFn: () =>
      createTask(projectId, {
        title: title.trim(),
        description: description.trim() || undefined,
        type,
        status,
        priority,
        assignee_id: assigneeId || null,
      }),
    onMutate: async () => {
      const snapshot = await applyOptimisticTaskCreate(
        queryClient,
        projectId,
        members,
        {
          title: title.trim(),
          description: description.trim() || null,
          type,
          status,
          priority,
          assigneeId,
        }
      );
      onOpenChange(false);
      return { snapshot };
    },
    onSuccess: (task) => {
      toast.success(`Created ${task.task_key}`);
      setTitle("");
      setDescription("");
      setType("FEATURE");
      setPriority("MEDIUM");
      setAssigneeId("");
    },
    onError: (err, _vars, context) => {
      rollbackTaskQueries(queryClient, context?.snapshot);
      onOpenChange(true);
      toast.error(extractApiError(err, "Failed to create task"));
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["project-tasks", projectId] });
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 2) return;
    mutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-zinc-800 bg-zinc-900">
        <DialogHeader>
          <DialogTitle>New Task</DialogTitle>
          <DialogDescription>
            Add a feature, chore, or task to this project board.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="task-title">Title</Label>
            <Input
              id="task-title"
              placeholder="Implement webhook signature verification"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="border-zinc-800 bg-zinc-950"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="task-desc">Description</Label>
            <textarea
              id="task-desc"
              placeholder="Acceptance criteria, technical notes, or links..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={textareaClassName}
            />
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div className="space-y-1.5">
              <Label>Type</Label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as TaskType)}
                className={selectClassName}
              >
                <option value="FEATURE">Feature</option>
                <option value="BUG">Bug</option>
                <option value="CHORE">Chore</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Status</Label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as TaskStatus)}
                className={selectClassName}
              >
                <option value="BACKLOG">Backlog</option>
                <option value="TODO">Todo</option>
                <option value="IN_PROGRESS">In Progress</option>
                <option value="IN_REVIEW">In Review</option>
                <option value="DONE">Done</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Priority</Label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className={selectClassName}
              >
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="CRITICAL">Critical</option>
              </select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Assignee</Label>
            <select
              value={assigneeId}
              onChange={(e) => setAssigneeId(e.target.value)}
              className={selectClassName}
            >
              <option value="">Unassigned</option>
              {members.map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.user.username} ({m.user.email})
                </option>
              ))}
            </select>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : null}
              Create Task
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ReportBugModal({
  open,
  onOpenChange,
  projectId,
  members,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  members: TeamMemberOut[];
}) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("HIGH");
  const [assigneeId, setAssigneeId] = useState("");
  const [steps, setSteps] = useState("");
  const [expected, setExpected] = useState("");
  const [actual, setActual] = useState("");

  const formatBugDescription = () =>
    [
      "### Steps to Reproduce",
      steps.trim() || "_Not provided_",
      "",
      "### Expected Behavior",
      expected.trim() || "_Not provided_",
      "",
      "### Actual Behavior",
      actual.trim() || "_Not provided_",
    ].join("\n");

  const mutation = useMutation({
    mutationFn: () =>
      createTask(projectId, {
        title: title.trim(),
        description: formatBugDescription(),
        type: "BUG",
        status: "TODO",
        priority,
        assignee_id: assigneeId || null,
      }),
    onMutate: async () => {
      const snapshot = await applyOptimisticTaskCreate(
        queryClient,
        projectId,
        members,
        {
          title: title.trim(),
          description: formatBugDescription(),
          type: "BUG",
          status: "TODO",
          priority,
          assigneeId,
        }
      );
      onOpenChange(false);
      return { snapshot };
    },
    onSuccess: (task) => {
      toast.success(`Bug ${task.task_key} reported`);
      setTitle("");
      setPriority("HIGH");
      setAssigneeId("");
      setSteps("");
      setExpected("");
      setActual("");
    },
    onError: (err, _vars, context) => {
      rollbackTaskQueries(queryClient, context?.snapshot);
      onOpenChange(true);
      toast.error(extractApiError(err, "Failed to report bug"));
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["project-tasks", projectId] });
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 2) return;
    mutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl border-zinc-800 bg-zinc-900">
        <DialogHeader>
          <DialogTitle>Report Bug</DialogTitle>
          <DialogDescription>
            Capture structured reproduction details for engineering triage.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="bug-title">Bug Summary</Label>
            <Input
              id="bug-title"
              placeholder="Refresh token interceptor loops when token is revoked"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="border-zinc-800 bg-zinc-950"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Severity / Priority</Label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className={selectClassName}
              >
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="CRITICAL">Critical</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Assignee</Label>
              <select
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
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
          <div className="space-y-1.5">
            <Label htmlFor="bug-steps">Steps to Reproduce</Label>
            <textarea
              id="bug-steps"
              placeholder={"1. Navigate to /projects/...\n2. Trigger action...\n3. Observe console"}
              value={steps}
              onChange={(e) => setSteps(e.target.value)}
              className={textareaClassName}
              required
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="bug-expected">Expected Behavior</Label>
              <textarea
                id="bug-expected"
                placeholder="Should redirect cleanly to /login"
                value={expected}
                onChange={(e) => setExpected(e.target.value)}
                className={textareaClassName}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bug-actual">Actual Behavior</Label>
              <textarea
                id="bug-actual"
                placeholder="Returns 401 repeatedly without clearing storage"
                value={actual}
                onChange={(e) => setActual(e.target.value)}
                className={textareaClassName}
                required
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="destructive"
              disabled={mutation.isPending}
            >
              {mutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : null}
              Submit Bug Report
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
