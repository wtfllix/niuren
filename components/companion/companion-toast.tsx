"use client";

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { Check, Info, TriangleAlert, CircleAlert } from "lucide-react";
import { CompanionToastQueue, EMPTY_TOAST, type CompanionToastInput, type CompanionToastSnapshot } from "./companion-toast-queue";

const ToastContext = createContext<{
  notify: (input: CompanionToastInput) => void;
  snapshot: CompanionToastSnapshot;
  preview?: CompanionToastInput;
} | null>(null);

export function CompanionToastProvider({ children, preview }: { children: ReactNode; preview?: CompanionToastInput }) {
  const [queue] = useState(() => new CompanionToastQueue());
  const snapshot = useSyncExternalStore(queue.subscribe, queue.getSnapshot, () => EMPTY_TOAST);
  useEffect(() => { queue.start(); return queue.dispose; }, [queue]);
  const value = useMemo(() => ({ notify: queue.notify, snapshot, preview }), [queue, snapshot, preview]);
  return <ToastContext.Provider value={value}>{children}</ToastContext.Provider>;
}

export function useCompanionToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error("Companion notifications require CompanionToastProvider");
  return context.notify;
}

export function useCompanionToastState() {
  const context = useContext(ToastContext);
  if (!context) throw new Error("Companion notifications require CompanionToastProvider");
  return context;
}

/** Anchored by the profile card: never consumes space in the rankings grid. */
export function CompanionToastViewport() {
  const context = useContext(ToastContext);
  if (!context) return null;
  const toast = context.snapshot.toast ?? context.preview;
  if (!toast) return null;
  // Historical notices use the global viewport, sharing this same queue.
  if (toast.key?.startsWith("backfill:")) return null;
  const icons = { success: Check, info: Info, warning: TriangleAlert, error: CircleAlert };
  const Icon = icons[toast.type];
  return <div key={context.snapshot.toast?.id ?? "preview"}
    className={`companion-toast is-${toast.type}`} data-phase={context.snapshot.toast ? context.snapshot.phase : "hold"}
    role={toast.type === "error" ? "alert" : "status"} aria-atomic="true">
    <Icon className="companion-toast-icon" size={14} strokeWidth={2} aria-hidden="true" />
    <span className="companion-toast-message">{toast.message}</span>
    {toast.reward !== undefined && toast.reward > 0 && <span className="companion-toast-reward">+{toast.reward} 积分</span>}
  </div>;
}
