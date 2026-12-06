"use client";

import { Loader2 } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { fetchMe } from "@/lib/api";
import { useAuthStore } from "@/store/use-auth-store";

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { accessToken, user, hasHydrated, setUser, logout } = useAuthStore();
  const [verifying, setVerifying] = useState(true);

  useEffect(() => {
    if (!hasHydrated) return;

    if (!accessToken) {
      setVerifying(false);
      const next = pathname ? `?next=${encodeURIComponent(pathname)}` : "";
      router.replace(`/login${next}`);
      return;
    }

    if (user) {
      setVerifying(false);
      return;
    }

    let cancelled = false;
    fetchMe()
      .then((me) => {
        if (!cancelled) {
          setUser(me);
          setVerifying(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          logout();
          setVerifying(false);
          router.replace("/login");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [hasHydrated, accessToken, user, pathname, router, setUser, logout]);

  if (!hasHydrated || verifying || !accessToken) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 text-zinc-400">
        <div className="flex items-center gap-2.5 rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-3 text-xs font-mono">
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
          <span>Verifying session...</span>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
