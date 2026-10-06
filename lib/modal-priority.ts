"use client";

import { useId, useLayoutEffect, useSyncExternalStore } from "react";

// All registered prompts share one visible slot. Higher priority suspends lower
// prompts; equal priorities are queued in mount order. Map loading reserves its
// slot until the current user's profile has been checked.
export const MODAL_PRIORITY = { announcement: 1, location: 2, account: 3 } as const;
const requests = new Map<string, number>();
const listeners = new Set<() => void>();
function winner() {
  let id = "";
  let priority = 0;
  for (const [candidate, value] of requests) {
    if (value > priority) { id = candidate; priority = value; }
  }
  return id;
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function publish() { for (const listener of listeners) listener(); }

export function useModalPriority(priority: number, enabled = true) {
  const id = useId();
  const active = useSyncExternalStore(subscribe, winner, () => "");
  useLayoutEffect(() => {
    if (!enabled) return;
    requests.set(id, priority);
    publish();
    return () => { requests.delete(id); publish(); };
  }, [enabled, id, priority]);
  return enabled && active === id;
}
