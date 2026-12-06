"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GitBranch, Loader2, Lock, Search } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { GitHubButton } from "@/components/auth/github-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { extractApiError } from "@/lib/api";
import { fetchGitHubRepos, linkProjectRepo } from "@/lib/github-api";

export function LinkRepoModal({
  open,
  onOpenChange,
  projectId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
}) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");

  const reposQuery = useQuery({
    queryKey: ["github-repos"],
    queryFn: fetchGitHubRepos,
    enabled: open,
    retry: false,
  });

  const linkMutation = useMutation({
    mutationFn: (repoFullName: string) =>
      linkProjectRepo(projectId, repoFullName),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["project", projectId] });
      queryClient.invalidateQueries({
        queryKey: ["project-github-activity", projectId],
      });
      if (res.webhook_registered) {
        toast.success(
          `Linked ${res.project.github_repo_full_name} with webhook #${res.webhook_id}`
        );
      } else {
        toast.success(`Linked ${res.project.github_repo_full_name}`, {
          description: res.webhook_message ?? undefined,
        });
      }
      onOpenChange(false);
    },
    onError: (err) =>
      toast.error(extractApiError(err, "Failed to link GitHub repository")),
  });

  const repos = (reposQuery.data ?? []).filter((repo) =>
    repo.full_name.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg border-zinc-800 bg-zinc-900">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-primary" />
            Link GitHub Repository
          </DialogTitle>
          <DialogDescription>
            Select a repository to sync commits, pull requests, and webhook
            task automation.
          </DialogDescription>
        </DialogHeader>

        {reposQuery.isError ? (
          <div className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-950 p-4">
            <p className="text-xs text-red-300">
              {extractApiError(
                reposQuery.error,
                "GitHub connection required to browse repositories."
              )}
            </p>
            <GitHubButton label="Reconnect GitHub Account" />
          </div>
        ) : (
          <div className="space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter repositories (owner/repo)..."
                className="border-zinc-800 bg-zinc-950 pl-8 text-xs"
              />
            </div>

            <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
              {reposQuery.isLoading ? (
                <div className="flex items-center justify-center py-8 text-xs text-zinc-400">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin text-primary" />
                  Loading your GitHub repositories...
                </div>
              ) : repos.length === 0 ? (
                <p className="py-6 text-center text-xs text-zinc-500">
                  No matching repositories found.
                </p>
              ) : (
                repos.map((repo) => (
                  <div
                    key={repo.full_name}
                    className="flex items-center justify-between gap-3 rounded-md border border-zinc-800 bg-zinc-950/70 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-mono text-xs font-medium text-zinc-100">
                          {repo.full_name}
                        </span>
                        {repo.private ? (
                          <Badge
                            variant="outline"
                            className="gap-1 border-zinc-700 px-1.5 py-0 text-[10px] text-zinc-400"
                          >
                            <Lock className="h-2.5 w-2.5" />
                            Private
                          </Badge>
                        ) : null}
                      </div>
                      <p className="truncate text-[11px] text-zinc-500">
                        {repo.description || `Branch: ${repo.default_branch}`}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={linkMutation.isPending}
                      onClick={() => linkMutation.mutate(repo.full_name)}
                      className="shrink-0 text-xs"
                    >
                      {linkMutation.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        "Link"
                      )}
                    </Button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
