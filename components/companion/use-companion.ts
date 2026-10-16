"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { CompanionBrowserClient, CompanionTopClient, INITIAL_COMPANION_VIEW, INITIAL_TOP_VIEW } from "@/lib/companion/browser-client";
import { POINT_BALANCE_EVENT } from "@/lib/point-feedback";

export function useCompanionSession() {
  const [client] = useState(() => new CompanionBrowserClient());
  const view = useSyncExternalStore(client.subscribe, client.getSnapshot, () => INITIAL_COMPANION_VIEW);
  const [now, setNow] = useState(0);
  useEffect(() => {
    client.mount();
    const clock = setInterval(() => setNow(Date.now()), 1000);
    const focus = () => { void client.refreshIdentity(); };
    const online = () => client.recover();
    const pagehide = (event: PageTransitionEvent) => { if (!event.persisted) client.stop(); };
    const pageshow = (event: PageTransitionEvent) => { if (event.persisted) { focus(); client.recover(); } };
    window.addEventListener("focus", focus);
    window.addEventListener(POINT_BALANCE_EVENT, client.refreshPoints);
    window.addEventListener("online", online);
    window.addEventListener("offline", client.disconnected);
    window.addEventListener("pagehide", pagehide);
    window.addEventListener("pageshow", pageshow);
    return () => {
      clearInterval(clock);
      window.removeEventListener("focus", focus);
      window.removeEventListener(POINT_BALANCE_EVENT, client.refreshPoints);
      window.removeEventListener("online", online);
      window.removeEventListener("offline", client.disconnected);
      window.removeEventListener("pagehide", pagehide);
      window.removeEventListener("pageshow", pageshow);
      client.unmount();
    };
  }, [client]);
  return { view, now, retry: client.recover, acceptStoreBalance: client.acceptStoreBalance };
}

export function useCompanionTop() {
  const [client] = useState(() => new CompanionTopClient());
  const view = useSyncExternalStore(client.subscribe, client.getSnapshot, () => INITIAL_TOP_VIEW);
  useEffect(() => {
    client.mount();
    const visible = () => { if (document.visibilityState !== "hidden") void client.refresh(); };
    document.addEventListener("visibilitychange", visible);
    return () => { document.removeEventListener("visibilitychange", visible); client.unmount(); };
  }, [client]);
  return view;
}
