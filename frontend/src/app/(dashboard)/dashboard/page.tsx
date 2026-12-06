"use client";

import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  Award,
  Bot,
  Bug,
  CheckCircle2,
  FolderKanban,
  GitBranch,
  KanbanSquare,
  Plus,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  UserPlus,
  Users,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { fetchTeamAnalytics } from "@/lib/analytics-api";
import {
  fetchTeamMembers,
  fetchTeamProjects,
  fetchTeams,
} from "@/lib/workspace-api";
import { useUIStore } from "@/store/use-ui-store";

const VelocityBarChart = dynamic(
  () =>
    import("@/components/dashboard/velocity-charts").then(
      (m) => m.VelocityBarChart
    ),
  {
    ssr: false,
    loading: () => (
      <div className="h-[220px] animate-pulse rounded-lg bg-zinc-950/60" />
    ),
  }
);

const BugSeverityChart = dynamic(
  () =>
    import("@/components/dashboard/velocity-charts").then(
      (m) => m.BugSeverityChart
    ),
  {
    ssr: false,
    loading: () => (
      <div className="h-[220px] animate-pulse rounded-lg bg-zinc-950/60" />
    ),
  }
);

const CreateTeamModal = dynamic(
  () =>
    import("@/components/workspace/workspace-modals").then(
      (m) => m.CreateTeamModal
    ),
  { ssr: false }
);

const CreateProjectModal = dynamic(
  () =>
    import("@/components/workspace/workspace-modals").then(
      (m) => m.CreateProjectModal
    ),
  { ssr: false }
);

const InviteMemberModal = dynamic(
  () =>
    import("@/components/workspace/workspace-modals").then(
      (m) => m.InviteMemberModal
    ),
  { ssr: false }
);

export default function DashboardPage() {
  const activeTeamId = useUIStore((s) => s.activeTeamId);
  const setActiveProjectId = useUIStore((s) => s.setActiveProjectId);

  const [createTeamOpen, setCreateTeamOpen] = useState(false);
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);

  const teamsQuery = useQuery({
    queryKey: ["teams"],
    queryFn: fetchTeams,
  });

  const teams = teamsQuery.data ?? [];
  const selectedTeam =
    teams.find((t) => t.id === activeTeamId) ?? teams[0] ?? null;

  const analyticsQuery = useQuery({
    queryKey: ["team-analytics", selectedTeam?.id],
    queryFn: () => fetchTeamAnalytics(selectedTeam!.id),
    enabled: Boolean(selectedTeam?.id),
  });

  const projectsQuery = useQuery({
    queryKey: ["team-projects", selectedTeam?.id],
    queryFn: () => fetchTeamProjects(selectedTeam!.id),
    enabled: Boolean(selectedTeam?.id),
  });

  const membersQuery = useQuery({
    queryKey: ["team-members", selectedTeam?.id],
    queryFn: () => fetchTeamMembers(selectedTeam!.id),
    enabled: Boolean(selectedTeam?.id),
  });

  const projects = projectsQuery.data ?? [];
  const members = membersQuery.data ?? [];
  const analytics = analyticsQuery.data;

  if (!teamsQuery.isLoading && !selectedTeam) {
    return (
      <div className="mx-auto max-w-2xl py-12">
        <Card className="border-zinc-800 bg-zinc-900">
          <CardHeader>
            <CardTitle className="text-lg">Welcome to DevSync</CardTitle>
            <CardDescription className="text-zinc-400">
              Create your first engineering team to unlock activity analytics,
              Kanban boards, bug tracking, and AI code reviews.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button onClick={() => setCreateTeamOpen(true)}>
              <Plus className="h-4 w-4" />
              Create Your First Team
            </Button>
          </CardContent>
        </Card>
        <CreateTeamModal
          open={createTeamOpen}
          onOpenChange={setCreateTeamOpen}
        />
      </div>
    );
  }

  const velocityDelta =
    (analytics?.tasks_completed_7d ?? 0) -
    (analytics?.tasks_completed_prev_7d ?? 0);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight">
              {selectedTeam?.name ?? "Engineering"} · Activity Dashboard
            </h1>
            {selectedTeam ? (
              <Badge variant="outline" className="font-mono text-[11px]">
                {selectedTeam.my_role}
              </Badge>
            ) : null}
          </div>
          <p className="mt-1 text-xs text-zinc-400">
            Team-wide sprint velocity, bug triage telemetry, AI security scores,
            and live activity.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {selectedTeam &&
          (selectedTeam.my_role === "OWNER" ||
            selectedTeam.my_role === "ADMIN") ? (
            <Button
              variant="outline"
              size="sm"
              className="border-zinc-800 bg-zinc-900"
              onClick={() => setInviteOpen(true)}
            >
              <UserPlus className="h-3.5 w-3.5" />
              Invite Member
            </Button>
          ) : null}
          <Button
            size="sm"
            disabled={!selectedTeam}
            onClick={() => setCreateProjectOpen(true)}
          >
            <Plus className="h-3.5 w-3.5" />
            New Project
          </Button>
        </div>
      </div>

      {/* Top Row: 4 KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-zinc-800 bg-zinc-900/90">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="text-xs font-medium text-zinc-400">
              Open Bugs
            </CardDescription>
            <Bug className="h-4 w-4 text-red-400" />
          </CardHeader>
          <CardContent className="space-y-1">
            <div className="text-2xl font-semibold tracking-tight">
              {analytics?.open_bugs_count ?? 0}
            </div>
            <p className="font-mono text-[11px] text-zinc-400">
              <span className="text-red-400">
                {analytics?.bugs_by_priority?.CRITICAL ?? 0} critical
              </span>{" "}
              · {analytics?.bugs_by_priority?.HIGH ?? 0} high
            </p>
          </CardContent>
        </Card>

        <Card className="border-zinc-800 bg-zinc-900/90">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="text-xs font-medium text-zinc-400">
              Tasks Completed (7d)
            </CardDescription>
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          </CardHeader>
          <CardContent className="space-y-1">
            <div className="text-2xl font-semibold tracking-tight">
              {analytics?.tasks_completed_7d ?? 0}
            </div>
            <p className="flex items-center gap-1 font-mono text-[11px]">
              {velocityDelta >= 0 ? (
                <span className="flex items-center gap-1 text-emerald-400">
                  <TrendingUp className="h-3 w-3" />+{velocityDelta} vs prev 7d
                </span>
              ) : (
                <span className="flex items-center gap-1 text-amber-400">
                  <TrendingDown className="h-3 w-3" />
                  {velocityDelta} vs prev 7d
                </span>
              )}
            </p>
          </CardContent>
        </Card>

        <Card className="border-zinc-800 bg-zinc-900/90">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="text-xs font-medium text-zinc-400">
              Avg AI Security Score
            </CardDescription>
            <ShieldCheck className="h-4 w-4 text-indigo-400" />
          </CardHeader>
          <CardContent className="space-y-1">
            <div className="text-2xl font-semibold tracking-tight">
              {analytics?.avg_ai_security_score ?? 0}
              <span className="text-sm font-normal text-zinc-500">/100</span>
            </div>
            <p className="font-mono text-[11px] text-zinc-400">
              Across all AI PR audits
            </p>
          </CardContent>
        </Card>

        <Card className="border-zinc-800 bg-zinc-900/90">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="text-xs font-medium text-zinc-400">
              PRs Reviewed by AI
            </CardDescription>
            <Bot className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent className="space-y-1">
            <div className="text-2xl font-semibold tracking-tight">
              {analytics?.total_prs_reviewed ?? 0}
            </div>
            <p className="font-mono text-[11px] text-zinc-400">
              {analytics?.total_tasks ?? 0} total tracked tasks
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Charts Row */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <VelocityBarChart data={analytics?.daily_activity ?? []} />
        </div>
        <div>
          <BugSeverityChart
            bugsByPriority={analytics?.bugs_by_priority ?? {}}
            tasksByStatus={analytics?.tasks_by_status ?? {}}
          />
        </div>
      </div>

      {/* Leaderboard & Unified Live Activity Feed */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="border-zinc-800 bg-zinc-900/85">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Award className="h-4 w-4 text-amber-400" />
              Team Contribution Leaderboard
            </CardTitle>
            <CardDescription className="text-xs text-zinc-400">
              Ranked by closed tasks &amp; GitHub commits
            </CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-zinc-800 p-0">
            {(analytics?.developer_leaderboard ?? []).length === 0 ? (
              <p className="px-5 py-6 text-xs text-zinc-500">
                No contributors recorded yet.
              </p>
            ) : (
              (analytics?.developer_leaderboard ?? []).map((entry, idx) => (
                <div
                  key={entry.user.id}
                  className="flex items-center justify-between px-5 py-3"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="w-5 font-mono text-xs text-zinc-500">
                      #{idx + 1}
                    </span>
                    <Avatar className="h-7 w-7 border-zinc-700">
                      {entry.user.avatar_url ? (
                        <AvatarImage
                          src={entry.user.avatar_url}
                          alt={entry.user.username}
                        />
                      ) : null}
                      <AvatarFallback className="text-[10px]">
                        {entry.user.username.slice(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-zinc-100">
                        {entry.user.username}
                      </p>
                      <p className="font-mono text-[10px] text-zinc-500">
                        {entry.tasks_closed} closed · {entry.commits_pushed}{" "}
                        commits
                      </p>
                    </div>
                  </div>
                  <Badge
                    variant="outline"
                    className="border-zinc-700 bg-zinc-950 font-mono text-[11px]"
                  >
                    {entry.score} pts
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="border-zinc-800 bg-zinc-900/85 lg:col-span-2">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Activity className="h-4 w-4 text-primary" />
              Unified Live Activity Feed
            </CardTitle>
            <CardDescription className="text-xs text-zinc-400">
              Latest task transitions, GitHub commits, and AI PR reviews
            </CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-zinc-800/80 p-0">
            {(analytics?.recent_activity_feed ?? []).length === 0 ? (
              <p className="px-5 py-8 text-center text-xs text-zinc-500">
                No recent activity yet. Create a task or run an AI PR review to
                populate the stream.
              </p>
            ) : (
              (analytics?.recent_activity_feed ?? []).slice(0, 10).map((item) => (
                <Link
                  key={item.id}
                  href={item.link_url}
                  className="flex items-start justify-between gap-3 px-5 py-3 transition-colors hover:bg-zinc-800/40"
                >
                  <div className="flex min-w-0 items-start gap-2.5">
                    <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded border border-zinc-800 bg-zinc-950">
                      {item.kind === "AI_REVIEW" ? (
                        <Bot className="h-3.5 w-3.5 text-indigo-400" />
                      ) : item.kind === "GITHUB" ? (
                        <GitBranch className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <KanbanSquare className="h-3.5 w-3.5 text-sky-400" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-zinc-100">
                        {item.title}
                      </p>
                      <p className="truncate text-[11px] text-zinc-400">
                        {item.subtitle}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Badge
                      variant="outline"
                      className="border-zinc-800 font-mono text-[10px]"
                    >
                      {item.project_key}
                    </Badge>
                    <span className="font-mono text-[10px] text-zinc-500">
                      {new Date(item.timestamp).toLocaleDateString()}
                    </span>
                  </div>
                </Link>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Projects & Team Members Section */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <FolderKanban className="h-3.5 w-3.5" />
            Projects ({projects.length})
          </h2>

          {projects.length === 0 ? (
            <Card className="border-dashed border-zinc-800 bg-zinc-900/50">
              <CardContent className="flex flex-col items-start gap-3 py-8">
                <p className="text-sm text-zinc-400">
                  No projects in this team yet.
                </p>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setCreateProjectOpen(true)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create Project
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {projects.map((project) => (
                <Card
                  key={project.id}
                  className="border-zinc-800 bg-zinc-900/90 transition-colors hover:border-zinc-700"
                >
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <Badge
                        variant="outline"
                        className="border-zinc-700 bg-zinc-950 font-mono text-[11px]"
                      >
                        {project.key}
                      </Badge>
                      {project.github_repo_full_name ? (
                        <span className="flex items-center gap-1 font-mono text-[11px] text-zinc-400">
                          <GitBranch className="h-3 w-3" />
                          {project.github_repo_full_name}
                        </span>
                      ) : null}
                    </div>
                    <CardTitle className="pt-1 text-base">
                      {project.name}
                    </CardTitle>
                    <CardDescription className="line-clamp-2 text-xs text-zinc-400">
                      {project.description || "No description provided."}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex gap-2">
                    <Button
                      asChild
                      size="sm"
                      variant="secondary"
                      className="flex-1 text-xs"
                      onClick={() => setActiveProjectId(project.id)}
                    >
                      <Link href={`/projects/${project.id}/board`}>
                        <KanbanSquare className="h-3.5 w-3.5" />
                        Board
                      </Link>
                    </Button>
                    <Button
                      asChild
                      size="sm"
                      variant="outline"
                      className="flex-1 border-zinc-800 bg-zinc-950 text-xs"
                      onClick={() => setActiveProjectId(project.id)}
                    >
                      <Link href={`/projects/${project.id}/issues`}>
                        <Bug className="h-3.5 w-3.5" />
                        Issues
                      </Link>
                    </Button>
                    <Button
                      asChild
                      size="sm"
                      variant="outline"
                      className="flex-1 border-zinc-800 bg-zinc-950 text-xs"
                      onClick={() => setActiveProjectId(project.id)}
                    >
                      <Link href={`/projects/${project.id}/code`}>
                        <GitBranch className="h-3.5 w-3.5" />
                        Code
                      </Link>
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3">
          <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <Users className="h-3.5 w-3.5" />
            Team Members ({members.length})
          </h2>

          <Card className="border-zinc-800 bg-zinc-900/90">
            <CardContent className="divide-y divide-zinc-800 p-0">
              {members.map((member) => (
                <div
                  key={member.id}
                  className="flex items-center justify-between px-4 py-3"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Avatar className="h-7 w-7 border-zinc-700">
                      {member.user.avatar_url ? (
                        <AvatarImage
                          src={member.user.avatar_url}
                          alt={member.user.username}
                        />
                      ) : null}
                      <AvatarFallback className="text-[10px]">
                        {member.user.username.slice(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-zinc-200">
                        {member.user.username}
                      </p>
                      <p className="truncate text-[11px] text-zinc-500">
                        {member.user.email}
                      </p>
                    </div>
                  </div>
                  <Badge variant="outline" className="font-mono text-[10px]">
                    {member.role}
                  </Badge>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>

      <CreateTeamModal open={createTeamOpen} onOpenChange={setCreateTeamOpen} />
      <InviteMemberModal
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        teamId={selectedTeam?.id ?? null}
      />
      <CreateProjectModal
        open={createProjectOpen}
        onOpenChange={setCreateProjectOpen}
        teamId={selectedTeam?.id ?? null}
      />
    </div>
  );
}
