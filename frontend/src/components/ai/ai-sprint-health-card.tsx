"use client";

import { useMutation } from "@tanstack/react-query";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Loader2,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { generateProjectProgressReport } from "@/lib/ai-api";
import { extractApiError } from "@/lib/api";
import type { SprintHealthStatus } from "@/types/ai";

function HealthStatusBadge({ status }: { status: SprintHealthStatus }) {
  if (status === "ON_TRACK") {
    return (
      <Badge className="gap-1 border-emerald-500/30 bg-emerald-500/15 font-mono text-[11px] text-emerald-300">
        <CheckCircle2 className="h-3 w-3" />
        ON TRACK
      </Badge>
    );
  }
  if (status === "AT_RISK") {
    return (
      <Badge className="gap-1 border-amber-500/30 bg-amber-500/15 font-mono text-[11px] text-amber-300">
        <AlertTriangle className="h-3 w-3" />
        AT RISK
      </Badge>
    );
  }
  return (
    <Badge className="gap-1 border-red-500/30 bg-red-500/15 font-mono text-[11px] text-red-300">
      <AlertTriangle className="h-3 w-3" />
      BEHIND
    </Badge>
  );
}

export function AISprintHealthCard({ projectId }: { projectId: string }) {
  const reportMutation = useMutation({
    mutationFn: () => generateProjectProgressReport(projectId),
    onError: (err) =>
      toast.error(extractApiError(err, "Failed to analyze sprint progress")),
  });

  const report = reportMutation.data;

  return (
    <Card className="border-zinc-800 bg-zinc-900/85">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Bot className="h-4 w-4 text-primary" />
            AI Sprint Health &amp; Bottleneck Analyzer
          </CardTitle>
          <CardDescription className="mt-0.5 text-xs text-zinc-400">
            Synthesizes open bugs, task completion, and 7-day commit velocity.
          </CardDescription>
        </div>

        <div className="flex items-center gap-2">
          {report ? <HealthStatusBadge status={report.health_status} /> : null}
          <Button
            size="sm"
            variant={report ? "outline" : "default"}
            className={report ? "border-zinc-800 bg-zinc-950" : undefined}
            disabled={reportMutation.isPending}
            onClick={() => reportMutation.mutate()}
          >
            {reportMutation.isPending ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Analyzing...
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                {report ? "Refresh AI Report" : "Analyze Progress with AI"}
              </>
            )}
          </Button>
        </div>
      </CardHeader>

      {report ? (
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            <div className="rounded-md border border-zinc-800 bg-zinc-950 p-2.5">
              <p className="font-mono text-[10px] text-zinc-500">COMPLETED</p>
              <p className="mt-1 font-mono text-sm font-semibold text-zinc-100">
                {report.metrics.completed_tasks}/{report.metrics.total_tasks}
              </p>
            </div>
            <div className="rounded-md border border-zinc-800 bg-zinc-950 p-2.5">
              <p className="font-mono text-[10px] text-zinc-500">OPEN BUGS</p>
              <p className="mt-1 font-mono text-sm font-semibold text-amber-300">
                {report.metrics.open_bugs}
              </p>
            </div>
            <div className="rounded-md border border-zinc-800 bg-zinc-950 p-2.5">
              <p className="font-mono text-[10px] text-zinc-500">CRITICAL</p>
              <p className="mt-1 font-mono text-sm font-semibold text-red-400">
                {report.metrics.critical_bugs}
              </p>
            </div>
            <div className="rounded-md border border-zinc-800 bg-zinc-950 p-2.5">
              <p className="font-mono text-[10px] text-zinc-500">COMMITS (7D)</p>
              <p className="mt-1 font-mono text-sm font-semibold text-emerald-400">
                {report.metrics.commits_last_7_days}
              </p>
            </div>
            <div className="rounded-md border border-zinc-800 bg-zinc-950 p-2.5">
              <p className="font-mono text-[10px] text-zinc-500">AI REVIEWS</p>
              <p className="mt-1 font-mono text-sm font-semibold text-indigo-400">
                {report.metrics.prs_reviewed_by_ai}
              </p>
            </div>
          </div>

          <div className="rounded-md border border-zinc-800 bg-zinc-950/75 p-3">
            <p className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              <TrendingUp className="h-3.5 w-3.5 text-primary" />
              Velocity Summary
            </p>
            <p className="text-xs leading-relaxed text-zinc-200">
              {report.velocity_summary}
            </p>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-md border border-zinc-800 bg-zinc-950/75 p-3">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-amber-400">
                Bottlenecks
              </p>
              {report.bottlenecks.length === 0 ? (
                <p className="text-xs text-zinc-500">No major bottlenecks flagged.</p>
              ) : (
                <ul className="space-y-1.5 text-xs text-zinc-300">
                  {report.bottlenecks.map((item, idx) => (
                    <li key={idx} className="flex gap-2">
                      <span className="text-amber-400">•</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-md border border-zinc-800 bg-zinc-950/75 p-3">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                Recommended Next Steps
              </p>
              {report.recommended_actions.length === 0 ? (
                <p className="text-xs text-zinc-500">Keep current sprint cadence.</p>
              ) : (
                <ul className="space-y-1.5 text-xs text-zinc-300">
                  {report.recommended_actions.map((item, idx) => (
                    <li key={idx} className="flex gap-2">
                      <span className="text-emerald-400">→</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </CardContent>
      ) : null}
    </Card>
  );
}
