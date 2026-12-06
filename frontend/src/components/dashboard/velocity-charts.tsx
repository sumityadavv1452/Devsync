"use client";

import { useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { DailyActivityPoint } from "@/types/analytics";

export function VelocityBarChart({ data }: { data: DailyActivityPoint[] }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const maxValue = Math.max(
    4,
    ...data.map((d) => Math.max(d.tasks_completed, d.commits))
  );

  const svgWidth = 640;
  const svgHeight = 220;
  const padLeft = 28;
  const padRight = 12;
  const padTop = 16;
  const padBottom = 28;
  const chartW = svgWidth - padLeft - padRight;
  const chartH = svgHeight - padTop - padBottom;
  const groupWidth = data.length > 0 ? chartW / data.length : chartW;
  const barWidth = Math.max(5, Math.min(12, groupWidth * 0.32));

  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <Card className="border-zinc-800 bg-zinc-900/85">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
        <div>
          <CardTitle className="text-sm">14-Day Engineering Velocity</CardTitle>
          <CardDescription className="text-xs text-zinc-400">
            Daily tasks closed and GitHub commits across all team projects
          </CardDescription>
        </div>

        <div className="flex items-center gap-4 text-[11px] text-zinc-400">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500" />
            Tasks Closed
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
            Commits
          </span>
        </div>
      </CardHeader>

      <CardContent className="space-y-2">
        <div className="relative w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="h-56 w-full min-w-[480px]"
            role="img"
            aria-label="14-day engineering velocity chart"
          >
            {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
              const y = padTop + chartH * (1 - ratio);
              const val = Math.round(maxValue * ratio);
              return (
                <g key={ratio}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={svgWidth - padRight}
                    y2={y}
                    stroke="#27272a"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={padLeft - 6}
                    y={y + 3}
                    textAnchor="end"
                    fill="#71717a"
                    fontSize="10"
                    fontFamily="monospace"
                  >
                    {val}
                  </text>
                </g>
              );
            })}

            {data.map((point, idx) => {
              const xCenter = padLeft + idx * groupWidth + groupWidth / 2;
              const taskH = (point.tasks_completed / maxValue) * chartH;
              const commitH = (point.commits / maxValue) * chartH;
              const isHovered = hoveredIdx === idx;

              return (
                <g
                  key={point.date}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className="cursor-pointer"
                >
                  {isHovered ? (
                    <rect
                      x={padLeft + idx * groupWidth + 2}
                      y={padTop}
                      width={Math.max(0, groupWidth - 4)}
                      height={chartH}
                      rx={4}
                      fill="rgba(99, 102, 241, 0.08)"
                    />
                  ) : null}

                  <rect
                    x={xCenter - barWidth - 1}
                    y={padTop + chartH - taskH}
                    width={barWidth}
                    height={Math.max(2, taskH)}
                    rx={2}
                    fill={point.tasks_completed > 0 ? "#6366f1" : "#27272a"}
                  />

                  <rect
                    x={xCenter + 1}
                    y={padTop + chartH - commitH}
                    width={barWidth}
                    height={Math.max(2, commitH)}
                    rx={2}
                    fill={point.commits > 0 ? "#10b981" : "#27272a"}
                  />

                  {idx % 2 === 0 || idx === data.length - 1 ? (
                    <text
                      x={xCenter}
                      y={svgHeight - 8}
                      textAnchor="middle"
                      fill={isHovered ? "#e4e4e7" : "#71717a"}
                      fontSize="9.5"
                      fontFamily="monospace"
                    >
                      {point.label}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>
        </div>

        <div className="flex h-6 items-center justify-between rounded border border-zinc-800/80 bg-zinc-950/70 px-3 font-mono text-[11px] text-zinc-400">
          {hovered ? (
            <>
              <span className="text-zinc-200">{hovered.date}</span>
              <span>
                Tasks closed:{" "}
                <strong className="text-indigo-400">
                  {hovered.tasks_completed}
                </strong>{" "}
                · Commits:{" "}
                <strong className="text-emerald-400">{hovered.commits}</strong>
              </span>
            </>
          ) : (
            <span>Hover over any day bar to inspect exact throughput.</span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

const SEVERITY_META: {
  key: string;
  label: string;
  barColor: string;
  textColor: string;
}[] = [
  {
    key: "CRITICAL",
    label: "Critical",
    barColor: "bg-red-500",
    textColor: "text-red-400",
  },
  {
    key: "HIGH",
    label: "High",
    barColor: "bg-amber-500",
    textColor: "text-amber-400",
  },
  {
    key: "MEDIUM",
    label: "Medium",
    barColor: "bg-sky-500",
    textColor: "text-sky-400",
  },
  {
    key: "LOW",
    label: "Low",
    barColor: "bg-zinc-500",
    textColor: "text-zinc-400",
  },
];

export function BugSeverityChart({
  bugsByPriority,
  tasksByStatus,
}: {
  bugsByPriority: Record<string, number>;
  tasksByStatus: Record<string, number>;
}) {
  const totalOpenBugs = Object.values(bugsByPriority).reduce(
    (acc, n) => acc + n,
    0
  );

  return (
    <Card className="border-zinc-800 bg-zinc-900/85">
      <CardHeader className="pb-3">
        <CardTitle className="text-sm">Bug Severity &amp; Workflow</CardTitle>
        <CardDescription className="text-xs text-zinc-400">
          Open bug distribution by priority and board stage breakdown
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-3">
          {SEVERITY_META.map((item) => {
            const count = bugsByPriority[item.key] ?? 0;
            const pct =
              totalOpenBugs > 0 ? Math.round((count / totalOpenBugs) * 100) : 0;
            return (
              <div key={item.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className={`font-medium ${item.textColor}`}>
                    {item.label}
                  </span>
                  <span className="font-mono text-zinc-300">
                    {count} ({pct}%)
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className={`h-full rounded-full transition-all ${item.barColor}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="border-t border-zinc-800 pt-3">
          <p className="mb-2 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            Tasks by Column
          </p>
          <div className="grid grid-cols-5 gap-1.5 text-center font-mono text-[10px]">
            {(
              [
                ["BACKLOG", "Backlog"],
                ["TODO", "Todo"],
                ["IN_PROGRESS", "Active"],
                ["IN_REVIEW", "Review"],
                ["DONE", "Done"],
              ] as const
            ).map(([statusKey, label]) => (
              <div
                key={statusKey}
                className="rounded border border-zinc-800 bg-zinc-950 p-1.5"
              >
                <p className="text-zinc-500">{label}</p>
                <p className="mt-0.5 text-xs font-semibold text-zinc-100">
                  {tasksByStatus[statusKey] ?? 0}
                </p>
              </div>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
