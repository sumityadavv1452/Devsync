"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bot,
  ExternalLink,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  GitPullRequest,
  Link2,
  RefreshCw,
  ShieldCheck,
  Webhook,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { GitHubButton } from "@/components/auth/github-button";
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
import { fetchProjectAIReviews, runPRReview } from "@/lib/ai-api";
import { extractApiError } from "@/lib/api";
import { fetchProjectGitHubActivity } from "@/lib/github-api";
import { fetchProject } from "@/lib/workspace-api";
import type { AIReviewOut } from "@/types/ai";
import type { GitHubPullOut } from "@/types/github";

const AIReviewModal = dynamic(
  () =>
    import("@/components/ai/ai-review-modal").then((m) => m.AIReviewModal),
  { ssr: false }
);

const AISprintHealthCard = dynamic(
  () =>
    import("@/components/ai/ai-sprint-health-card").then(
      (m) => m.AISprintHealthCard
    ),
  { ssr: false }
);

const LinkRepoModal = dynamic(
  () =>
    import("@/components/workspace/link-repo-modal").then(
      (m) => m.LinkRepoModal
    ),
  { ssr: false }
);

function PullStateBadge({ pr }: { pr: GitHubPullOut }) {
  if (pr.merged) {
    return (
      <Badge className="gap-1 border-violet-500/30 bg-violet-500/15 text-[10px] text-violet-300">
        <GitMerge className="h-2.5 w-2.5" />
        Merged
      </Badge>
    );
  }
  if (pr.state === "open") {
    return (
      <Badge className="gap-1 border-emerald-500/30 bg-emerald-500/15 text-[10px] text-emerald-300">
        <GitPullRequest className="h-2.5 w-2.5" />
        Open
      </Badge>
    );
  }
  return (
    <Badge className="gap-1 border-zinc-700 bg-zinc-800 text-[10px] text-zinc-400">
      Closed
    </Badge>
  );
}

export default function ProjectCodePage() {
  const { projectId } = useParams<{ projectId: string }>();
  const queryClient = useQueryClient();
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [activePR, setActivePR] = useState<GitHubPullOut | null>(null);
  const [selectedReview, setSelectedReview] = useState<AIReviewOut | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const projectQuery = useQuery({
    queryKey: ["project", projectId],
    queryFn: () => fetchProject(projectId),
    enabled: Boolean(projectId),
  });

  const project = projectQuery.data;
  const hasLinkedRepo = Boolean(project?.github_repo_full_name);

  const activityQuery = useQuery({
    queryKey: ["project-github-activity", projectId],
    queryFn: () => fetchProjectGitHubActivity(projectId),
    enabled: Boolean(projectId && hasLinkedRepo),
    retry: false,
  });

  const reviewsQuery = useQuery({
    queryKey: ["project-ai-reviews", projectId],
    queryFn: () => fetchProjectAIReviews(projectId),
    enabled: Boolean(projectId),
  });

  const reviewMutation = useMutation({
    mutationFn: ({
      prNumber,
      force,
      postComment,
    }: {
      prNumber: number;
      force?: boolean;
      postComment?: boolean;
    }) => runPRReview(projectId, prNumber, { force, postComment }),
    onSuccess: (data) => {
      setReviewError(null);
      setSelectedReview(data);
      queryClient.invalidateQueries({
        queryKey: ["project-ai-reviews", projectId],
      });
      if (data.posted_to_github) {
        toast.success(`AI Review posted to PR #${data.pr_number}`);
      } else {
        toast.success(
          data.cached
            ? `Loaded cached AI Review for PR #${data.pr_number}`
            : `AI Review completed for PR #${data.pr_number}`
        );
      }
    },
    onError: (err) => {
      const msg = extractApiError(err, "AI code review failed");
      setReviewError(msg);
      toast.error(msg);
    },
  });

  const handleRunAIReview = (pr: GitHubPullOut) => {
    setActivePR(pr);
    setSelectedReview(null);
    setReviewError(null);
    setReviewModalOpen(true);
    reviewMutation.mutate({ prNumber: pr.number });
  };

  if (projectQuery.isLoading) {
    return (
      <p className="font-mono text-xs text-zinc-500">
        Loading repository configuration...
      </p>
    );
  }

  if (!hasLinkedRepo) {
    return (
      <div className="mx-auto max-w-2xl py-10">
        <Card className="border-zinc-800 bg-zinc-900">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-base">
                <GitBranch className="h-4 w-4 text-primary" />
                Connect a GitHub Repository
              </CardTitle>
              <Badge variant="outline" className="font-mono text-[11px]">
                {project?.key}
              </Badge>
            </div>
            <CardDescription className="text-xs text-zinc-400">
              Link a GitHub repository to stream live commits, track pull
              requests, and automatically move DevSync tasks via webhook events.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-3">
            <Button size="sm" onClick={() => setLinkModalOpen(true)}>
              <Link2 className="h-3.5 w-3.5" />
              Link GitHub Repository
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href={`/projects/${projectId}/board`}>Back to Board</Link>
            </Button>
          </CardContent>
        </Card>

        <LinkRepoModal
          open={linkModalOpen}
          onOpenChange={setLinkModalOpen}
          projectId={projectId}
        />
      </div>
    );
  }

  const activity = activityQuery.data;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-semibold tracking-tight">
              Code Activity &amp; Pull Requests
            </h1>
            <Badge
              variant="outline"
              className="gap-1.5 border-zinc-700 bg-zinc-900 font-mono text-xs"
            >
              <GitBranch className="h-3 w-3 text-primary" />
              {project?.github_repo_full_name}
            </Badge>
            <Badge
              variant={project?.github_webhook_id ? "success" : "secondary"}
              className="gap-1 font-mono text-[10px]"
            >
              <Webhook className="h-2.5 w-2.5" />
              {project?.github_webhook_id ? "Webhook Active" : "Manual / Local"}
            </Badge>
          </div>
          <p className="mt-0.5 text-xs text-zinc-400">
            Commits and PRs referencing{" "}
            <code className="font-mono text-zinc-300">
              {project?.key}-&lt;number&gt;
            </code>{" "}
            sync automatically with your board.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            className="border-zinc-800 bg-zinc-900"
            onClick={() => activityQuery.refetch()}
            disabled={activityQuery.isFetching}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${activityQuery.isFetching ? "animate-spin" : ""}`}
            />
            Sync
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="border-zinc-800 bg-zinc-900"
            onClick={() => setLinkModalOpen(true)}
          >
            <Link2 className="h-3.5 w-3.5" />
            Change Repo
          </Button>
        </div>
      </div>

      {activityQuery.isError ? (
        <Card className="border-red-500/30 bg-zinc-900">
          <CardHeader>
            <CardTitle className="text-sm text-red-300">
              Unable to load GitHub activity
            </CardTitle>
            <CardDescription className="text-xs text-zinc-400">
              {extractApiError(
                activityQuery.error,
                "GitHub authentication expired or missing."
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="max-w-xs">
            <GitHubButton label="Reconnect GitHub Account" />
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="border-zinc-800 bg-zinc-900/80">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2">
                  <GitPullRequest className="h-4 w-4 text-primary" />
                  Pull Requests
                </span>
                <Badge variant="secondary" className="font-mono text-[10px]">
                  {activity?.pull_requests.length ?? 0}
                </Badge>
              </CardTitle>
              <CardDescription className="text-xs">
                Open, merged, and closed pull requests from GitHub.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {activityQuery.isLoading ? (
                <p className="font-mono text-xs text-zinc-500">
                  Fetching pull requests...
                </p>
              ) : !activity || activity.pull_requests.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  No pull requests found in this repository.
                </p>
              ) : (
                activity.pull_requests.map((pr) => (
                  <div
                    key={pr.number}
                    className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-950/75 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <PullStateBadge pr={pr} />
                          <span className="font-mono text-xs text-zinc-400">
                            #{pr.number}
                          </span>
                          {pr.linked_task_keys.map((key) => (
                            <Badge
                              key={key}
                              variant="outline"
                              className="border-primary/40 bg-primary/10 font-mono text-[10px] text-primary"
                            >
                              {key}
                            </Badge>
                          ))}
                        </div>
                        <a
                          href={pr.html_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-100 hover:text-primary"
                        >
                          <span>{pr.title}</span>
                          <ExternalLink className="h-3 w-3 shrink-0 text-zinc-500" />
                        </a>
                      </div>

                      <Button
                        size="sm"
                        variant="secondary"
                        className="shrink-0 text-xs"
                        onClick={() => handleRunAIReview(pr)}
                      >
                        <Bot className="h-3.5 w-3.5 text-primary" />
                        Run AI Review
                      </Button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                      <div className="flex items-center gap-2">
                        <Avatar className="h-4 w-4 border-zinc-700">
                          {pr.author_avatar_url ? (
                            <AvatarImage
                              src={pr.author_avatar_url}
                              alt={pr.author_login}
                            />
                          ) : null}
                          <AvatarFallback className="text-[8px]">
                            {pr.author_login.slice(0, 2).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <span>{pr.author_login}</span>
                      </div>
                      <span className="font-mono">
                        {pr.head_ref} → {pr.base_ref}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card className="border-zinc-800 bg-zinc-900/80">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2">
                  <GitCommitHorizontal className="h-4 w-4 text-emerald-400" />
                  Recent Commits
                </span>
                <Badge variant="secondary" className="font-mono text-[10px]">
                  {activity?.commits.length ?? 0}
                </Badge>
              </CardTitle>
              <CardDescription className="text-xs">
                Latest commits on default branch with linked DevSync tasks.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {activityQuery.isLoading ? (
                <p className="font-mono text-xs text-zinc-500">
                  Fetching commits...
                </p>
              ) : !activity || activity.commits.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  No commits found in this repository.
                </p>
              ) : (
                activity.commits.map((commit) => (
                  <div
                    key={commit.sha}
                    className="rounded-lg border border-zinc-800 bg-zinc-950/75 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="line-clamp-2 text-xs font-medium text-zinc-100">
                        {commit.message.split("\n")[0]}
                      </p>
                      <a
                        href={commit.html_url}
                        target="_blank"
                        rel="noreferrer"
                        className="shrink-0 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300 hover:border-primary/50"
                      >
                        {commit.short_sha}
                      </a>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                      <span>{commit.author_login ?? commit.author_name}</span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {commit.linked_task_keys.map((key) => {
                          const matched = activity.matched_tasks[key];
                          return (
                            <Badge
                              key={key}
                              variant="outline"
                              className="border-emerald-500/30 bg-emerald-500/10 font-mono text-[10px] text-emerald-300"
                            >
                              {key}
                              {matched ? ` · ${matched.status}` : ""}
                            </Badge>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <AISprintHealthCard projectId={projectId} />

      <Card className="border-zinc-800 bg-zinc-900/80">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Past AI Code Reviews
            </span>
            <Badge variant="secondary" className="font-mono text-[10px]">
              {reviewsQuery.data?.length ?? 0}
            </Badge>
          </CardTitle>
          <CardDescription className="text-xs">
            Click any review to inspect findings or convert issues into bug tasks.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!reviewsQuery.data || reviewsQuery.data.length === 0 ? (
            <p className="text-xs text-zinc-500">
              No AI PR reviews recorded yet. Click &ldquo;Run AI Review&rdquo; on any pull request above.
            </p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {reviewsQuery.data.map((review) => (
                <button
                  key={review.id}
                  type="button"
                  onClick={() => {
                    setActivePR(null);
                    setReviewError(null);
                    setSelectedReview(review);
                    setReviewModalOpen(true);
                  }}
                  className="flex flex-col gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/75 p-3.5 text-left transition-colors hover:border-primary/50"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-zinc-300">
                      PR #{review.pr_number} · {review.commit_sha.slice(0, 7)}
                    </span>
                    <div className="flex items-center gap-1.5 font-mono text-[10px]">
                      <Badge variant="outline">Sec {review.security_score}</Badge>
                      <Badge variant="outline">Qual {review.quality_score}</Badge>
                    </div>
                  </div>
                  <p className="line-clamp-1 text-xs font-medium text-zinc-100">
                    {review.pr_title}
                  </p>
                  <p className="line-clamp-2 text-[11px] text-zinc-400">
                    {review.summary}
                  </p>
                </button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <LinkRepoModal
        open={linkModalOpen}
        onOpenChange={setLinkModalOpen}
        projectId={projectId}
      />

      <AIReviewModal
        open={reviewModalOpen}
        onOpenChange={setReviewModalOpen}
        projectId={projectId}
        review={selectedReview}
        isLoading={reviewMutation.isPending}
        error={reviewError}
        prHtmlUrl={activePR?.html_url}
        onForceRerun={
          selectedReview
            ? (postComment) =>
                reviewMutation.mutate({
                  prNumber: selectedReview.pr_number,
                  force: true,
                  postComment,
                })
            : undefined
        }
      />
    </div>
  );
}
