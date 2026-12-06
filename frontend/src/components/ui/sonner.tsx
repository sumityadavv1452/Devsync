"use client";

import { Toaster as SonnerToaster, type ToasterProps } from "sonner";

export function Sonner(props: ToasterProps) {
  return (
    <SonnerToaster
      theme="dark"
      toastOptions={{
        classNames: {
          toast:
            "border border-zinc-800 bg-zinc-900 text-zinc-100 shadow-lg",
          description: "text-zinc-400",
          actionButton: "bg-primary text-primary-foreground",
          cancelButton: "bg-zinc-800 text-zinc-300",
        },
      }}
      {...props}
    />
  );
}
