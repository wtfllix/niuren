"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CompanionState } from "@/lib/companions/types";

const SLEEP_DELAY = 30_000;

/** Visual feedback only; independent of companion presence and crediting. */
export function useCowCompanion(userId: string | undefined) {
  const [visual, setVisual] = useState<{ userId: typeof userId; state: CompanionState }>({ userId, state: "active" });
  const sleepTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  if (visual.userId !== userId) setVisual({ userId, state: "active" });

  const clearTimers = useCallback(() => {
    clearTimeout(sleepTimer.current);
    sleepTimer.current = undefined;
  }, []);
  const scheduleSleep = useCallback(() => {
    sleepTimer.current = setTimeout(() => {
      sleepTimer.current = undefined;
      setVisual({ userId, state: "sleep" });
    }, SLEEP_DELAY);
  }, [userId]);

  const markInteraction = useCallback(() => {
    clearTimers();
    setVisual((current) => current.userId === userId && current.state === "active" ? current : { userId, state: "active" });
    scheduleSleep();
  }, [clearTimers, scheduleSleep, userId]);

  useEffect(() => {
    scheduleSleep();
    const activityEvents = ["pointermove", "pointerdown", "keydown", "touchstart", "scroll", "click"] as const;
    const options = { passive: true, capture: true };
    const visible = () => { if (document.visibilityState !== "hidden") markInteraction(); };
    const resume = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      markInteraction();
    };
    for (const name of activityEvents) window.addEventListener(name, markInteraction, options);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("focus", visible);
    window.addEventListener("pagehide", clearTimers);
    window.addEventListener("pageshow", resume);
    return () => {
      clearTimers();
      for (const name of activityEvents) window.removeEventListener(name, markInteraction, options);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("focus", visible);
      window.removeEventListener("pagehide", clearTimers);
      window.removeEventListener("pageshow", resume);
    };
  }, [clearTimers, markInteraction, scheduleSleep]);

  return { state: visual.userId === userId ? visual.state : "active" as CompanionState };
}
