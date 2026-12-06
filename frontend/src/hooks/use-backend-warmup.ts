"use client";

import { useEffect } from "react";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const API_V1_URL =
  process.env.NEXT_PUBLIC_API_V1_URL ?? `${API_BASE_URL}/api/v1`;

let lastWarmupAt = 0;
const WARMUP_COOLDOWN_MS = 60_000;

/**
 * Fires a lightweight, deduplicated GET /api/v1/health ping on mount so cold
 * serverless/Render backend containers wake up while the user reads or logs in.
 */
export function useBackendWarmup(): void {
  useEffect(() => {
    const now = Date.now();
    if (now - lastWarmupAt < WARMUP_COOLDOWN_MS) {
      return;
    }
    lastWarmupAt = now;

    const controller = new AbortController();
    fetch(`${API_V1_URL}/health`, {
      method: "GET",
      signal: controller.signal,
      cache: "no-store",
    }).catch(() => {
      // Ignore network/abort errors during background warmup.
    });

    return () => {
      controller.abort();
    };
  }, []);
}
