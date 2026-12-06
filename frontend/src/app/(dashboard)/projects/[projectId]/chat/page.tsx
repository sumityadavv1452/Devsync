"use client";

import { useParams } from "next/navigation";
import { TeamChatPanel } from "@/components/workspace/team-chat-panel";

export default function ProjectChatPage() {
  const { projectId } = useParams<{ projectId: string }>();

  return (
    <div className="mx-auto flex h-[calc(100vh-7.5rem)] max-w-4xl flex-col">
      <TeamChatPanel projectId={projectId} className="flex-1" />
    </div>
  );
}
