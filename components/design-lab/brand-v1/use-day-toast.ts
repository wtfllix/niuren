"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CompanionToastQueue, EMPTY_TOAST } from "@/components/companion/companion-toast-queue";

/** A private instance of the existing queue: never consumes account/point notices.
 * The queue has no public dismiss API. Manual exit/clear stays inside this lab adapter. */
export function useDayToast(reduced: boolean) {
  const [queue] = useState(() => new CompanionToastQueue());
  const [closing, setClosing] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const snapshot = useSyncExternalStore(queue.subscribe, queue.getSnapshot, () => EMPTY_TOAST);
  useEffect(() => { queue.start(); return () => { clearTimeout(timer.current); queue.dispose(); }; }, [queue]);
  const clear = () => { clearTimeout(timer.current); queue.dispose(); queue.start(); setClosing(false); };
  const notify = () => {
    clear();
    queue.notify({ type: "success", message: "签到成功！今天又多了一天陪伴。", key: "day-checkin" });
  };
  const dismiss = () => {
    if (closing) return;
    setClosing(true);
    const delay = reduced || matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 210;
    timer.current = setTimeout(clear, delay);
  };
  return { snapshot: { ...snapshot, phase: closing ? "exit" as const : snapshot.phase }, notify, dismiss, clear };
}
