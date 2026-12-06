"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bug,
  ChevronDown,
  FolderKanban,
  GitBranch,
  KanbanSquare,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  MessageSquareCode,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Terminal,
  UserPlus,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { NotificationBell } from "@/components/workspace/notification-bell";
import { useProjectSocket } from "@/hooks/use-project-socket";
import { fetchProjectAIReviews } from "@/lib/ai-api";
import { fetchTeamAnalytics } from "@/lib/analytics-api";
import { fetchProjectGitHubActivity } from "@/lib/github-api";
import {
  fetchProject,
  fetchProjectTasks,
  fetchTeamProjects,
  fetchTeams,
} from "@/lib/workspace-api";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/use-auth-store";
import { useRealtimeStore } from "@/store/use-realtime-store";
import { useUIStore } from "@/store/use-ui-store";
import type { ProjectOut, TeamOut } from "@/types/workspace";

const TeamChatPanel = dynamic(
  () =>
    import("@/components/workspace/team-chat-panel").then(
      (m) => m.TeamChatPanel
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

const CreateTeamModal = dynamic(
  () =>
    import("@/components/workspace/workspace-modals").then(
      (m) => m.CreateTeamModal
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

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useParams<{ projectId?: string }>();
  const queryClient = useQueryClient();
  const routeProjectId = params?.projectId ?? null;

  const { user, logout } = useAuthStore();
  const {
    sidebarCollapsed,
    activeTeamId,
    activeProjectId,
    globalSearch,
    toggleSidebar,
    setActiveTeamId,
    setActiveProjectId,
    setGlobalSearch,
  } = useUIStore();

  const [createTeamOpen, setCreateTeamOpen] = useState(false);
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);

  const teamsQuery = useQuery<TeamOut[]>({
    queryKey: ["teams"],
    queryFn: fetchTeams,
  });

  const teams = teamsQuery.data ?? [];
  const selectedTeam =
    teams.find((t: TeamOut) => t.id === activeTeamId) ?? teams[0] ?? null;

  useEffect(() => {
    if (selectedTeam && selectedTeam.id !== activeTeamId) {
      setActiveTeamId(selectedTeam.id);
    }
  }, [selectedTeam, activeTeamId, setActiveTeamId]);

  const projectsQuery = useQuery<ProjectOut[]>({
    queryKey: ["team-projects", selectedTeam?.id],
    queryFn: () => fetchTeamProjects(selectedTeam!.id),
    enabled: Boolean(selectedTeam?.id),
  });

  const projects = useMemo(
    () => projectsQuery.data ?? [],
    [projectsQuery.data]
  );

  useEffect(() => {
    if (routeProjectId && routeProjectId !== activeProjectId) {
      setActiveProjectId(routeProjectId);
    } else if (!activeProjectId && projects[0]) {
      setActiveProjectId(projects[0].id);
    }
  }, [routeProjectId, activeProjectId, projects, setActiveProjectId]);

  const currentProject =
    projects.find((p: ProjectOut) => p.id === (routeProjectId ?? activeProjectId)) ??
    projects[0] ??
    null;

  useProjectSocket(currentProject?.id ?? null);
  const {
    chatDrawerOpen,
    toggleChatDrawer,
    setChatDrawerOpen,
    onlineUsersByProject,
  } = useRealtimeStore();
  const onlineCount = currentProject
    ? (onlineUsersByProject[currentProject.id]?.length ?? 0)
    : 0;

  const currentViewLabel = pathname.includes("/board")
    ? "Board"
    : pathname.includes("/issues")
      ? "Issues & Bugs"
      : pathname.includes("/code")
        ? "Code & PRs"
        : pathname.includes("/chat")
          ? "Team Chat"
          : "Dashboard";

  const handleLogout = () => {
    logout();
    router.replace("/login");
  };

  const prefetchProjectBase = (projectId: string) => {
    void queryClient.prefetchQuery({
      queryKey: ["project", projectId],
      queryFn: () => fetchProject(projectId),
      staleTime: 30_000,
    });
  };

  const prefetchProjectBoard = (projectId: string) => {
    prefetchProjectBase(projectId);
    void queryClient.prefetchQuery({
      queryKey: ["project-tasks", projectId],
      queryFn: () => fetchProjectTasks(projectId),
      staleTime: 30_000,
    });
  };

  const prefetchProjectIssues = (projectId: string) => {
    prefetchProjectBase(projectId);
    void queryClient.prefetchQuery({
      queryKey: [
        "project-tasks",
        projectId,
        {
          type: undefined,
          status: undefined,
          priority: undefined,
          assignee_id: undefined,
          search: undefined,
        },
      ],
      queryFn: () => fetchProjectTasks(projectId, {}),
      staleTime: 30_000,
    });
  };

  const prefetchProjectCode = (project: ProjectOut) => {
    prefetchProjectBase(project.id);
    void queryClient.prefetchQuery({
      queryKey: ["project-ai-reviews", project.id],
      queryFn: () => fetchProjectAIReviews(project.id),
      staleTime: 30_000,
    });
    if (project.github_repo_full_name) {
      void queryClient.prefetchQuery({
        queryKey: ["project-github-activity", project.id],
        queryFn: () => fetchProjectGitHubActivity(project.id),
        staleTime: 30_000,
      });
    }
  };

  const quickNav = [
    {
      label: "Dashboard",
      href: "/dashboard",
      icon: LayoutDashboard,
      active: pathname === "/dashboard",
      disabled: false,
      onPrefetch: () => {
        if (!selectedTeam) return;
        void queryClient.prefetchQuery({
          queryKey: ["team-analytics", selectedTeam.id],
          queryFn: () => fetchTeamAnalytics(selectedTeam.id),
          staleTime: 30_000,
        });
      },
    },
    {
      label: "Board",
      href: currentProject ? `/projects/${currentProject.id}/board` : "/dashboard",
      icon: KanbanSquare,
      active: pathname.includes("/board"),
      disabled: !currentProject,
      onPrefetch: () => {
        if (currentProject) prefetchProjectBoard(currentProject.id);
      },
    },
    {
      label: "Issues & Bugs",
      href: currentProject ? `/projects/${currentProject.id}/issues` : "/dashboard",
      icon: Bug,
      active: pathname.includes("/issues"),
      disabled: !currentProject,
      onPrefetch: () => {
        if (currentProject) prefetchProjectIssues(currentProject.id);
      },
    },
    {
      label: "Code & PRs",
      href: currentProject ? `/projects/${currentProject.id}/code` : "/dashboard",
      icon: GitBranch,
      active: pathname.includes("/code"),
      disabled: !currentProject,
      onPrefetch: () => {
        if (currentProject) prefetchProjectCode(currentProject);
      },
    },
    {
      label: "Team Chat",
      href: currentProject ? `/projects/${currentProject.id}/chat` : "/dashboard",
      icon: MessageSquareCode,
      active: pathname.includes("/chat"),
      disabled: !currentProject,
      onPrefetch: undefined,
    },
  ];

  return (
    <div className="flex min-h-screen bg-zinc-950 text-zinc-100">
      <aside
        className={cn(
          "flex shrink-0 flex-col border-r border-zinc-800 bg-zinc-900/75 transition-all duration-200",
          sidebarCollapsed ? "w-16" : "w-64"
        )}
      >
        <div className="flex h-14 items-center justify-between border-b border-zinc-800 px-3.5">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-primary/40 bg-primary/15 text-primary">
              <Terminal className="h-4 w-4" />
            </div>
            {!sidebarCollapsed ? (
              <span className="text-sm font-semibold tracking-tight">
                DevSync
              </span>
            ) : null}
          </Link>
        </div>

        {!sidebarCollapsed ? (
          <div className="border-b border-zinc-800 p-3">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  className="w-full justify-between border-zinc-800 bg-zinc-950 px-2.5 text-xs"
                >
                  <span className="truncate font-medium">
                    {selectedTeam ? selectedTeam.name : "Select Team"}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-56 border-zinc-800 bg-zinc-900">
                <DropdownMenuLabel>Teams</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {teams.map((team: TeamOut) => (
                  <DropdownMenuItem
                    key={team.id}
                    onClick={() => {
                      setActiveTeamId(team.id);
                      setActiveProjectId(null);
                      router.push("/dashboard");
                    }}
                    className="justify-between"
                  >
                    <span className="truncate">{team.name}</span>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {team.my_role}
                    </Badge>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => setCreateTeamOpen(true)}>
                  <Plus className="h-3.5 w-3.5" />
                  Create Team
                </DropdownMenuItem>
                {selectedTeam &&
                (selectedTeam.my_role === "OWNER" ||
                  selectedTeam.my_role === "ADMIN") ? (
                  <DropdownMenuItem onClick={() => setInviteOpen(true)}>
                    <UserPlus className="h-3.5 w-3.5" />
                    Invite Member
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : null}

        <nav className="flex-1 space-y-5 overflow-y-auto p-3">
          <div className="space-y-1">
            {!sidebarCollapsed ? (
              <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Workspace
              </p>
            ) : null}
            {quickNav.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  aria-disabled={item.disabled}
                  onMouseEnter={() => {
                    if (!item.disabled) item.onPrefetch?.();
                  }}
                  className={cn(
                    "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium transition-colors",
                    item.active
                      ? "bg-primary/15 text-primary"
                      : "text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100",
                    item.disabled && "pointer-events-none opacity-45"
                  )}
                  title={item.label}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!sidebarCollapsed ? <span>{item.label}</span> : null}
                </Link>
              );
            })}
          </div>

          {!sidebarCollapsed ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between px-2">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Projects
                </p>
                <button
                  type="button"
                  onClick={() => setCreateProjectOpen(true)}
                  disabled={!selectedTeam}
                  className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-40"
                  title="Create project"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>

              {projects.length === 0 ? (
                <p className="px-2 text-xs text-zinc-500">
                  {selectedTeam
                    ? "No projects yet."
                    : "Create a team to add projects."}
                </p>
              ) : (
                projects.map((project: ProjectOut) => {
                  const isCurrent = currentProject?.id === project.id;
                  return (
                    <Link
                      key={project.id}
                      href={`/projects/${project.id}/board`}
                      onClick={() => setActiveProjectId(project.id)}
                      onMouseEnter={() => prefetchProjectBoard(project.id)}
                      className={cn(
                        "flex items-center justify-between rounded-md px-2.5 py-1.5 text-xs transition-colors",
                        isCurrent
                          ? "bg-zinc-800 text-zinc-100"
                          : "text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200"
                      )}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <FolderKanban className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                        <span className="truncate">{project.name}</span>
                      </span>
                      <span className="font-mono text-[10px] text-zinc-500">
                        {project.key}
                      </span>
                    </Link>
                  );
                })
              )}
            </div>
          ) : null}
        </nav>

        <div className="border-t border-zinc-800 p-3">
          {!sidebarCollapsed ? (
            <div className="flex items-center justify-between gap-2">
              <Button
                variant="outline"
                size="sm"
                className="flex-1 border-zinc-800 bg-zinc-950 text-xs"
                onClick={() => setCreateTeamOpen(true)}
              >
                <Plus className="h-3.5 w-3.5" />
                Team
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="flex-1 border-zinc-800 bg-zinc-950 text-xs"
                disabled={!selectedTeam}
                onClick={() => setCreateProjectOpen(true)}
              >
                <Plus className="h-3.5 w-3.5" />
                Project
              </Button>
            </div>
          ) : null}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-zinc-800 bg-zinc-950/90 px-5 backdrop-blur">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleSidebar}
              aria-label="Toggle sidebar"
              className="h-8 w-8 text-zinc-400 hover:text-zinc-100"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </Button>

            <div className="flex min-w-0 items-center gap-1.5 text-xs">
              <span className="truncate text-zinc-400">
                {selectedTeam?.name ?? "No Team"}
              </span>
              {currentProject ? (
                <>
                  <span className="text-zinc-600">/</span>
                  <span className="truncate font-medium text-zinc-200">
                    {currentProject.name}
                  </span>
                </>
              ) : null}
              <span className="text-zinc-600">/</span>
              <span className="truncate font-mono text-zinc-300">
                {currentViewLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="relative hidden w-64 sm:block">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
              <Input
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search tasks (e.g. DEV-1)..."
                className="h-8 border-zinc-800 bg-zinc-900 pl-8 text-xs"
              />
            </div>

            {currentProject && !pathname.includes("/chat") ? (
              <Button
                variant={chatDrawerOpen ? "secondary" : "outline"}
                size="sm"
                onClick={toggleChatDrawer}
                className="h-8 gap-1.5 border-zinc-800 bg-zinc-900 text-xs"
              >
                <MessageSquare className="h-3.5 w-3.5 text-primary" />
                <span className="hidden md:inline">Chat</span>
                {onlineCount > 0 ? (
                  <span className="flex items-center gap-1 font-mono text-[10px] text-emerald-400">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    {onlineCount}
                  </span>
                ) : null}
              </Button>
            ) : null}

            <NotificationBell />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="gap-2 px-2 hover:bg-zinc-900"
                >
                  <Avatar className="h-7 w-7 border-zinc-700">
                    {user?.avatar_url ? (
                      <AvatarImage src={user.avatar_url} alt={user.username} />
                    ) : null}
                    <AvatarFallback>
                      {user?.username?.slice(0, 2).toUpperCase() ?? "DS"}
                    </AvatarFallback>
                  </Avatar>
                  <span className="hidden font-mono text-xs text-zinc-300 md:inline">
                    {user?.username}
                  </span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-52 border-zinc-800 bg-zinc-900"
              >
                <DropdownMenuLabel className="font-normal">
                  <p className="text-xs font-medium text-zinc-100">
                    {user?.username}
                  </p>
                  <p className="truncate text-[11px] text-zinc-400">
                    {user?.email}
                  </p>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleLogout} className="text-red-300">
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <div className="flex min-h-0 flex-1">
          <main className="min-w-0 flex-1 overflow-x-hidden p-6">{children}</main>

          {chatDrawerOpen && currentProject && !pathname.includes("/chat") ? (
            <aside className="sticky top-14 flex h-[calc(100vh-3.5rem)] w-80 shrink-0 flex-col border-l border-zinc-800 bg-zinc-950 p-3 xl:w-96">
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="font-mono text-[11px] text-zinc-400">
                  #{currentProject.key} Live Channel
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 text-zinc-400 hover:text-zinc-100"
                  onClick={() => setChatDrawerOpen(false)}
                  aria-label="Close chat drawer"
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
              <TeamChatPanel
                projectId={currentProject.id}
                className="min-h-0 flex-1"
              />
            </aside>
          ) : null}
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
        onCreated={(projectId) => router.push(`/projects/${projectId}/board`)}
      />
    </div>
  );
}
