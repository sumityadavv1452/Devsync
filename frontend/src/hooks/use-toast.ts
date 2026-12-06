"use client";

import * as React from "react";

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant?: "default" | "destructive";
}

type Listener = (toasts: ToastMessage[]) => void;

const listeners = new Set<Listener>();
let toastQueue: ToastMessage[] = [];

function emit() {
  for (const listener of listeners) {
    listener(toastQueue);
  }
}

export function toast(input: Omit<ToastMessage, "id">): string {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  toastQueue = [...toastQueue.slice(-4), { ...input, id }];
  emit();
  return id;
}

export function dismissToast(id: string): void {
  toastQueue = toastQueue.filter((item) => item.id !== id);
  emit();
}

export function useToast() {
  const [toasts, setToasts] = React.useState<ToastMessage[]>(toastQueue);

  React.useEffect(() => {
    listeners.add(setToasts);
    return () => {
      listeners.delete(setToasts);
    };
  }, []);

  return {
    toasts,
    toast,
    dismiss: dismissToast,
  };
}
