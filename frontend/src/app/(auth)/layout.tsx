import { Terminal } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-zinc-950 px-4 py-12 text-zinc-100">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(99,102,241,0.12),transparent_48%)]"
      />
      <div className="relative z-10 mb-6 flex items-center gap-2.5">
        <Link
          href="/"
          className="flex items-center gap-2.5 rounded-md transition-opacity hover:opacity-90"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-primary/40 bg-primary/15 text-primary">
            <Terminal className="h-4 w-4" />
          </div>
          <span className="text-base font-semibold tracking-tight">DevSync</span>
        </Link>
      </div>
      <div className="relative z-10 w-full max-w-md">{children}</div>
    </div>
  );
}
