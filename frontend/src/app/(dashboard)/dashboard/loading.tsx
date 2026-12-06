export default function DashboardLoading() {
  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <div className="h-6 w-56 animate-pulse rounded-md bg-muted/60" />
          <div className="h-4 w-80 animate-pulse rounded-md bg-muted/40" />
        </div>
        <div className="h-9 w-36 animate-pulse rounded-md bg-muted/50" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div
            key={index}
            className="h-28 animate-pulse rounded-xl border border-border/60 bg-card/60 p-4"
          />
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-7">
        <div className="h-72 animate-pulse rounded-xl border border-border/60 bg-card/60 lg:col-span-4" />
        <div className="h-72 animate-pulse rounded-xl border border-border/60 bg-card/60 lg:col-span-3" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="h-64 animate-pulse rounded-xl border border-border/60 bg-card/60" />
        <div className="h-64 animate-pulse rounded-xl border border-border/60 bg-card/60" />
      </div>
    </div>
  );
}
