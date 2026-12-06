"use client";

import {
  Bot,
  GitBranch,
  KanbanSquare,
  MessageSquareCode,
  Sparkles,
  Terminal,
} from "lucide-react";
import Link from "next/link";
import { HealthStatusCard } from "@/components/health-status-card";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useBackendWarmup } from "@/hooks/use-backend-warmup";
import { useAuthStore } from "@/store/use-auth-store";

const PILLARS = [
  {
    title: "GitHub Repository Sync",
    description:
      "Webhook-driven commit, branch, and pull request telemetry linked straight to tasks.",
    icon: GitBranch,
    phase: "Phase 4",
  },
  {
    title: "Kanban & Bug Tracking",
    description:
      "Linear-speed issue workflows with drag-and-drop columns and priority triage.",
    icon: KanbanSquare,
    phase: "Phase 3",
  },
  {
    title: "AI Code & Sprint Review",
    description:
      "Automated PR diff analysis, security scoring, and sprint velocity reports.",
    icon: Bot,
    phase: "Phase 5",
  },
  {
    title: "Real-Time Team Chat",
    description:
      "Redis Pub/Sub WebSocket channels for live board updates and project messaging.",
    icon: MessageSquareCode,
    phase: "Phase 6",
  },
];

export default function HomePage() {
  useBackendWarmup();
  const { isAuthenticated, user } = useAuthStore();

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-30 border-b border-border/80 bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-primary/40 bg-primary/15 text-primary">
              <Terminal className="h-4 w-4" />
            </div>
            <span className="text-sm font-semibold tracking-tight">DevSync</span>
            <Badge variant="outline" className="font-mono text-[11px]">
              v0.2.0 · Phase 2
            </Badge>
          </div>

          <div className="flex items-center gap-3">
            <Dialog>
              <DialogTrigger asChild>
                <Button size="sm" variant="outline">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  Architecture
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>DevSync Monorepo Foundation</DialogTitle>
                  <DialogDescription>
                    Phase 2 schema &amp; authentication with Next.js App Router,
                    FastAPI, async SQLAlchemy, Alembic, PostgreSQL, and Redis.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-2 rounded-md border border-border bg-background p-3 font-mono text-xs text-muted-foreground">
                  <p>frontend/ → Next.js 15 + TypeScript + Tailwind + Shadcn UI</p>
                  <p>backend/  → FastAPI + SQLAlchemy Async + Alembic + Redis</p>
                  <p>infra     → docker-compose.yml (PostgreSQL 16 + Redis 7)</p>
                </div>
              </DialogContent>
            </Dialog>

            {isAuthenticated && user ? (
              <Button asChild size="sm">
                <Link href="/dashboard">Dashboard</Link>
              </Button>
            ) : (
              <div className="flex items-center gap-2">
                <Button asChild size="sm" variant="ghost">
                  <Link href="/login">Sign in</Link>
                </Button>
                <Button asChild size="sm">
                  <Link href="/register">Get started</Link>
                </Button>
              </div>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="ghost" className="gap-2 px-2">
                  <Avatar className="h-6 w-6">
                    <AvatarFallback>
                      {user?.username?.slice(0, 2).toUpperCase() ?? "DS"}
                    </AvatarFallback>
                  </Avatar>
                  <span className="text-xs text-muted-foreground">
                    {user?.username ?? "Workspace"}
                  </span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>DevSync Environment</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/login">Sign in</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/register">Create account</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/dashboard">Dashboard</Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-6 py-10">
        <section className="grid gap-6 lg:grid-cols-5">
          <div className="space-y-4 lg:col-span-3">
            <Badge className="font-mono">AI-Powered Engineering Hub</Badge>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
              Ship faster with unified code, tasks, and AI reviews.
            </h1>
            <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
              DevSync connects GitHub repository events, Kanban issue tracking,
              real-time team collaboration, and automated LLM diff analysis in
              one dark-mode-first workspace.
            </p>
            <div className="flex max-w-md items-center gap-2 pt-2">
              <Input
                placeholder="Search projects, issues, or PRs (Phase 3+)"
                readOnly
                className="font-mono text-xs"
              />
              <Button variant="secondary" size="sm">
                Ready
              </Button>
            </div>
          </div>

          <div className="lg:col-span-2">
            <HealthStatusCard />
          </div>
        </section>

        <Tabs defaultValue="modules" className="w-full">
          <TabsList>
            <TabsTrigger value="modules">Platform Modules</TabsTrigger>
            <TabsTrigger value="stack">Stack Constraints</TabsTrigger>
          </TabsList>

          <TabsContent value="modules">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {PILLARS.map((pillar) => {
                const Icon = pillar.icon;
                return (
                  <Card
                    key={pillar.title}
                    className="border-border/80 transition-colors hover:border-primary/40"
                  >
                    <CardHeader className="space-y-2 pb-3">
                      <div className="flex items-center justify-between">
                        <div className="flex h-8 w-8 items-center justify-center rounded-md bg-secondary text-primary">
                          <Icon className="h-4 w-4" />
                        </div>
                        <Badge variant="secondary" className="font-mono text-[11px]">
                          {pillar.phase}
                        </Badge>
                      </div>
                      <CardTitle className="text-sm">{pillar.title}</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <CardDescription className="text-xs leading-relaxed">
                        {pillar.description}
                      </CardDescription>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </TabsContent>

          <TabsContent value="stack">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Monorepo Tech Stack</CardTitle>
                <CardDescription className="text-xs">
                  Configured in Phase 1 and ready for Phase 2 database &amp; auth models.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 font-mono text-xs sm:grid-cols-2">
                <div className="rounded-md border border-border bg-background/50 p-3">
                  <p className="font-semibold text-foreground">Frontend (/frontend)</p>
                  <p className="mt-1 text-muted-foreground">
                    Next.js 15 App Router, TypeScript strict, Tailwind CSS, Shadcn UI,
                    Lucide Icons, Zustand, TanStack Query
                  </p>
                </div>
                <div className="rounded-md border border-border bg-background/50 p-3">
                  <p className="font-semibold text-foreground">Backend (/backend)</p>
                  <p className="mt-1 text-muted-foreground">
                    Python 3.12, FastAPI, SQLAlchemy Async, Alembic, Pydantic v2,
                    PostgreSQL 16, Redis 7
                  </p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
