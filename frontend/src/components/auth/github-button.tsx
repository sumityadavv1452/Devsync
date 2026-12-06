"use client";

import { GitBranch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getGitHubOAuthUrl } from "@/lib/api";

interface GitHubButtonProps {
  label?: string;
  disabled?: boolean;
}

export function GitHubButton({
  label = "Continue with GitHub",
  disabled = false,
}: GitHubButtonProps) {
  const handleGitHubRedirect = () => {
    window.location.href = getGitHubOAuthUrl();
  };

  return (
    <Button
      type="button"
      variant="outline"
      className="w-full border-zinc-800 bg-zinc-950 hover:bg-zinc-800/80"
      onClick={handleGitHubRedirect}
      disabled={disabled}
    >
      <GitBranch className="h-4 w-4 text-zinc-200" />
      <span>{label}</span>
    </Button>
  );
}
