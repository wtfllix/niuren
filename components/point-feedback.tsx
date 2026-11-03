"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { Check } from "lucide-react";
import { useCompanionToastState } from "@/components/companion/companion-toast";
import { POINT_REWARD_EVENT, type PointFeedback as Feedback } from "@/lib/point-feedback";

/** Global reward feedback reuses the companion queue; it never awards points. */
export function PointFeedback() {
  const pathname = usePathname();
  const { notify, snapshot } = useCompanionToastState();
  const seen = useRef(new Set<string>());
  const pendingAcknowledgements = useRef(new Set<string>());
  const disabled = pathname.startsWith("/manage") || pathname.startsWith("/danmu/studio") || pathname === "/design-lab" || pathname.startsWith("/design-lab/");

  useEffect(() => {
    const reward = (event: Event) => {
      const detail = (event as CustomEvent<Feedback>).detail;
      if (seen.current.has(detail.key)) return;
      seen.current.add(detail.key);
      notify({ type: "success", key: detail.key, message: detail.message, reward: detail.amount });
    };
    window.addEventListener(POINT_REWARD_EVENT, reward);
    return () => { window.removeEventListener(POINT_REWARD_EVENT, reward); };
  }, [notify]);

  useEffect(() => {
    if (disabled || (process.env.NODE_ENV === "development" && new URLSearchParams(window.location.search).get("preview") === "1")) return;
    const controller = new AbortController();
    let inFlight = false;
    const load = async () => {
      if (inFlight || document.visibilityState === "hidden") return;
      inFlight = true;
      try {
        // Retry acknowledgements independently of the reward/notification query.
        for (const id of pendingAcknowledgements.current) {
          const response = await fetch("/api/account/point-notifications", {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }), signal: controller.signal,
          });
          if (response.ok) pendingAcknowledgements.current.delete(id);
        }
        const response = await fetch("/api/account/point-notifications", { cache: "no-store", signal: controller.signal });
        if (!response.ok) return;
        const { notifications } = await response.json() as { notifications: { id: string; amount: number }[] };
        if (controller.signal.aborted) return;
        for (const notification of notifications) {
          const key = `backfill:${notification.id}`;
          if (seen.current.has(key)) continue;
          seen.current.add(key);
          notify({ type: "success", key, message: "历史互动积分已补发，共", reward: notification.amount, priority: "low" });
        }
      } catch { /* A failed notice request must not interrupt the page. */ }
      finally { inFlight = false; }
    };
    const timer = setTimeout(() => void load(), 0);
    window.addEventListener("focus", load);
    window.addEventListener("online", load);
    return () => { clearTimeout(timer); controller.abort(); window.removeEventListener("focus", load); window.removeEventListener("online", load); };
  }, [disabled, pathname, notify]);

  useEffect(() => {
    const key = snapshot.toast?.key;
    // A queued toast has not been seen yet. Acknowledge only after it is visible.
    if (disabled || document.visibilityState === "hidden" || snapshot.phase !== "hold" || !key?.startsWith("backfill:")) return;
    const id = key.slice("backfill:".length);
    pendingAcknowledgements.current.add(id);
    void fetch("/api/account/point-notifications", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }),
    }).then(response => { if (response.ok) pendingAcknowledgements.current.delete(id); }).catch(() => {});
  }, [snapshot, disabled]);

  if (disabled || !snapshot.toast) return null;
  if (pathname === "/companion" && !snapshot.toast.key?.startsWith("backfill:")) return null;
  const toast = <div className="point-feedback" data-phase={snapshot.phase} role="status" aria-live="polite" aria-atomic="true">
    <Check size={16} aria-hidden="true" />
    <span>{snapshot.toast.message} {snapshot.toast.reward !== undefined && snapshot.toast.reward > 0 && <strong>+{snapshot.toast.reward} 积分</strong>}</span>
  </div>;
  const scope = pathname === "/companion" ? document.getElementById("companion-theme") : null;
  return scope ? createPortal(toast, scope) : toast;
}
