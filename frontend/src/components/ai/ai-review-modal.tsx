"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  Bot,
  Bug,
  CheckCircle2,
  Code2,
  Info,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { extractApiError } from "@/lib/api";
import { createTask } from "@/lib/workspace-api";
import type { AIFinding, AIReviewOut, FindingSeverity } from "@/types/ai";
import type { TaskPriority } from "@/types/workspace";

function ScoreGauge({ label, score }: { label: string; score: number }) {
  const clamped = Math.max(0, Math.min(100, score));
  const colorClass =
    clamped >= 80
      ? "text-emerald-400 border-emerald-500/30 bg-emerald-500/10"
      : clamped >= 55
        ? "text-amber-400 border-amber-500/30 bg-amber-500/10"
        : "text-red-400 border-red-500/30 bg-red-500/10";
  const barClass =
    clamped >= 80
      ? "bg-emerald-500"
      : clamped >= 55
        ? "bg-amber-500"
        : "bg-red-500";

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3.5">
      <div className="flex items-center justify-between">
        <span className="text-xs text-zinc-400">{label}</span>
        <span
          className={`rounded border px-2 py-0.5 font-mono text-xs font-semibold ${colorClass}`}
        >
          {clamped}/100
        </span>
      </div>
      <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
        <div
          className={`h-full rounded-full transition-all ${barClass}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

function SeverityBadge({ severity }: { severity: FindingSeverity }) {
  if (severity === "CRITICAL") {
    return (
      <Badge className="gap-1 border-red-500/30 bg-red-500/15 text-[10px] text-red-300">
        <AlertCircle className="h-2.5 w-2.5" />
        CRITICAL
      </Badge>
    );
  }
  if (severity === "WARNING") {
    return (
      <Badge className="gap-1 border-amber-500/30 bg-amber-500/15 text-[10px] text-amber-300">
        <AlertTriangle className="h-2.5 w-2.5" />
        WARNING
      </Badge>
    );
  }
  return (
    <Badge className="gap-1 border-sky-500/30 bg-sky-500/15 text-[10px] text-sky-300">
      <Info className="h-2.5 w-2.5" />
      INFO
    </Badge>
  );
}

function mapSeverityToPriority(severity: FindingSeverity): TaskPriority {
  if (severity === "CRITICAL") return "CRITICAL";
  if (severity === "WARNING") return "HIGH";
  return "MEDIUM";
}

export function AIReviewModal({
  open,
  onOpenChange,
  projectId,
  review,
  isLoading,
  error,
  prHtmlUrl,
  onForceRerun,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  review: AIReviewOut | null;
  isLoading: boolean;
  error: string | null;
  prHtmlUrl?: string;
  onForceRerun?: (postComment: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [convertedIndices, setConvertedIndices] = useState<
    Record<number, string>
  >({});

  const convertMutation = useMutation({
    mutationFn: async ({
      finding,
    }: {
      index: number;
      finding: AIFinding;
    }) => {
      if (!review) throw new Error("Missing review context");
      const title = `[AI PR #${review.pr_number}] ${finding.issue.slice(0, 180)}`;
      const description = [
        `Generated from DevSync AI Code Review on PR #${review.pr_number} (${review.pr_title}).`,
        "",
        `**File:** \`${finding.file_path}\` ${finding.line_hint ? `(${finding.line_hint})` : ""}`,
        `**Severity:** ${finding.severity} | **Category:** ${finding.category}`,
        "",
        "### Issue",
        finding.issue,
        "",
        "### Suggested Fix",
        "```",
        finding.suggested_fix,
        "```",
      ].join("\n");

      return createTask(projectId, {
        title,
        description,
        type: "BUG",
        status: "TODO",
        priority: mapSeverityToPriority(finding.severity),
        linked_pr_url: prHtmlUrl || undefined,
      });
    },
    onSuccess: (task, vars) => {
      setConvertedIndices((prev) => ({
        ...prev,
        [vars.index]: task.task_key,
      }));
      queryClient.invalidateQueries({ queryKey: ["project-tasks", projectId] });
      toast.success(`Created bug task ${task.task_key}`);
    },
    onError: (err) =>
      toast.error(extractApiError(err, "Failed to create bug task")),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] max-w-3xl overflow-y-auto border-zinc-800 bg-zinc-900">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <DialogTitle className="flex items-center gap-2 text-base">
              <Bot className="h-4 w-4 text-primary" />
              {review
                ? `AI Code Review · PR #${review.pr_number}`
                : "AI Pull Request Review"}
            </DialogTitle>
            {review ? (
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="font-mono text-[10px]">
                  {review.commit_sha.slice(0, 7)}
                </Badge>
                {review.cached ? (
                  <Badge variant="secondary" className="font-mono text-[10px]">
                    Cached
                  </Badge>
                ) : null}
              </div>
            ) : null}
          </div>
          <DialogDescription className="text-xs text-zinc-400">
            {review?.pr_title ??
              "Analyzing pull request diff for bugs, security risks, and architectural quality."}
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="flex flex-col items-center justify-center gap-3 py-12">
            <Loader2 className="h-7 w-7 animate-spin text-primary" />
            <p className="font-mono text-xs text-zinc-400">
              Inspecting diff and running structured AI analysis...
            </p>
          </div>
        ) : error ? (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-300">
            {error}
          </div>
        ) : review ? (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <ScoreGauge label="Security Score" score={review.security_score} />
              <ScoreGauge label="Code Quality Score" score={review.quality_score} />
            </div>

            <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-4">
              <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                Executive Summary
              </h4>
              <p className="text-xs leading-relaxed text-zinc-200">
                {review.summary}
              </p>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Findings ({review.findings.length})
                </h4>
                {onForceRerun ? (
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 border-zinc-800 bg-zinc-950 text-xs"
                      onClick={() => onForceRerun(false)}
                    >
                      <RefreshCw className="h-3 w-3" />
                      Re-run
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="h-7 text-xs"
                      onClick={() => onForceRerun(true)}
                    >
                      Re-run &amp; Post to PR
                    </Button>
                  </div>
                ) : null}
              </div>

              {review.findings.length === 0 ? (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-4 text-xs text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  No bugs, security flaws, or critical warnings detected in this diff.
                </div>
              ) : (
                review.findings.map((finding, idx) => {
                  const createdKey = convertedIndices[idx];
                  return (
                    <div
                      key={`${finding.file_path}-${idx}`}
                      className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-950/80 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <SeverityBadge severity={finding.severity} />
                          <Badge
                            variant="outline"
                            className="border-zinc-700 font-mono text-[10px]"
                          >
                            {finding.category}
                          </Badge>
                          <span className="flex items-center gap-1 font-mono text-[11px] text-zinc-300">
                            <Code2 className="h-3 w-3 text-zinc-500" />
                            {finding.file_path}
                            {finding.line_hint ? `:${finding.line_hint}` : ""}
                          </span>
                        </div>

                        {createdKey ? (
                          <Badge
                            variant="success"
                            className="font-mono text-[10px]"
                          >
                            Created {createdKey}
                          </Badge>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 border-zinc-800 bg-zinc-900 text-xs"
                            disabled={convertMutation.isPending}
                            onClick={() =>
                              convertMutation.mutate({ index: idx, finding })
                            }
                          >
                            <Bug className="h-3 w-3 text-red-400" />
                            Convert to Bug Task
                          </Button>
                        )}
                      </div>

                      <p className="text-xs leading-relaxed text-zinc-200">
                        {finding.issue}
                      </p>

                      {finding.suggested_fix ? (
                        <pre className="overflow-x-auto rounded-md border border-zinc-800 bg-zinc-900 p-2.5 font-mono text-[11px] text-emerald-300">
                          <code>{finding.suggested_fix}</code>
                        </pre>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
