"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type CowCompanionState = "idle" | "active" | "sleep";
const ACTIVE_DURATION = 700;
const SLEEP_DELAY = 30_000;

/** Visual feedback only; independent of companion presence and crediting. */
export function useCowCompanion(userId: string | undefined) {
  const [visual, setVisual] = useState<{ userId: typeof userId; state: CowCompanionState }>({ userId, state: "idle" });
  const activeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const sleepTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  if (visual.userId !== userId) setVisual({ userId, state: "idle" });

  const clearTimers = useCallback(() => {
    clearTimeout(activeTimer.current);
    clearTimeout(sleepTimer.current);
    activeTimer.current = undefined;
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
    setVisual({ userId, state: "active" });
    activeTimer.current = setTimeout(() => {
      activeTimer.current = undefined;
      setVisual({ userId, state: "idle" });
    }, ACTIVE_DURATION);
    scheduleSleep();
  }, [clearTimers, scheduleSleep, userId]);

  useEffect(() => {
    scheduleSleep();
    const resume = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      clearTimers();
      setVisual({ userId, state: "idle" });
      scheduleSleep();
    };
    window.addEventListener("pagehide", clearTimers);
    window.addEventListener("pageshow", resume);
    return () => {
      clearTimers();
      window.removeEventListener("pagehide", clearTimers);
      window.removeEventListener("pageshow", resume);
    };
  }, [clearTimers, scheduleSleep, userId]);

  return { state: visual.userId === userId ? visual.state : "idle" as CowCompanionState, markInteraction };
}
