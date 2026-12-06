export default function ProjectWorkspaceLoading() {
  return (
    <div className="space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <div className="h-6 w-52 animate-pulse rounded-md bg-muted/60" />
          <div className="h-4 w-72 animate-pulse rounded-md bg-muted/40" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-9 w-28 animate-pulse rounded-md bg-muted/50" />
          <div className="h-9 w-28 animate-pulse rounded-md bg-muted/50" />
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {Array.from({ length: 3 }).map((_, columnIndex) => (
          <div
            key={columnIndex}
            className="space-y-3 rounded-xl border border-border/60 bg-card/40 p-4"
          >
            <div className="h-5 w-32 animate-pulse rounded bg-muted/60" />
            <div className="h-24 animate-pulse rounded-lg bg-muted/40" />
            <div className="h-24 animate-pulse rounded-lg bg-muted/35" />
          </div>
        ))}
      </div>
    </div>
  );
}
