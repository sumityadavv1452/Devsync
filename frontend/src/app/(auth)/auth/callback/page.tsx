"use client";

import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { extractApiError, fetchMe } from "@/lib/api";
import { useAuthStore } from "@/store/use-auth-store";

function CallbackHandler() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const setTokens = useAuthStore((state) => state.setTokens);
  const setUser = useAuthStore((state) => state.setUser);
  const logout = useAuthStore((state) => state.logout);

  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const errorParam = searchParams.get("error");
    const token = searchParams.get("token");
    const refreshToken = searchParams.get("refresh_token") ?? "";

    if (errorParam) {
      setStatus("error");
      setErrorMessage(`GitHub OAuth error: ${errorParam}`);
      return;
    }

    if (!token) {
      setStatus("error");
      setErrorMessage("Missing authentication token in OAuth callback.");
      return;
    }

    let cancelled = false;
    setTokens(token, refreshToken);

    fetchMe()
      .then((user) => {
        if (cancelled) return;
        setUser(user);
        setStatus("success");
        toast.success(`Signed in as ${user.username}`);
        router.replace("/dashboard");
      })
      .catch((err) => {
        if (cancelled) return;
        logout();
        setStatus("error");
        setErrorMessage(
          extractApiError(err, "Failed to verify GitHub session.")
        );
      });

    return () => {
      cancelled = true;
    };
  }, [searchParams, setTokens, setUser, logout, router]);

  return (
    <Card className="border-zinc-800 bg-zinc-900/90 shadow-2xl">
      <CardHeader className="space-y-1 text-center">
        <CardTitle className="text-lg">GitHub Authentication</CardTitle>
        <CardDescription className="text-xs text-zinc-400">
          Completing your OAuth handshake with DevSync
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col items-center gap-4 py-6">
        {status === "loading" ? (
          <>
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
            <p className="font-mono text-xs text-zinc-400">
              Verifying access token and loading profile...
            </p>
          </>
        ) : status === "success" ? (
          <>
            <CheckCircle2 className="h-8 w-8 text-emerald-400" />
            <p className="font-mono text-xs text-emerald-300">
              Authenticated! Redirecting to dashboard...
            </p>
          </>
        ) : (
          <>
            <AlertCircle className="h-8 w-8 text-red-400" />
            <p className="text-center text-xs text-red-300">{errorMessage}</p>
            <Button asChild variant="outline" size="sm">
              <Link href="/login">Back to Sign In</Link>
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-48 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900">
          <Loader2 className="h-5 w-5 animate-spin text-primary" />
        </div>
      }
    >
      <CallbackHandler />
    </Suspense>
  );
}
