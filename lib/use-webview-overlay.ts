"use client";

import { useEffect, useRef } from "react";
import {
  ensureWebviewBridgeListener,
  registerWebviewOverlay,
  unregisterWebviewOverlay,
} from "@/lib/webview-bridge";

/**
 * Tells the native half (APP-019) that a supported React overlay is open and
 * how to close it. The overlay itself still owns its own state; this only keeps
 * the shared stack in sync so Android hardware back can close the topmost one.
 *
 * `open` must be derived from render state and the hook must be called
 * unconditionally so the effect order stays stable across renders.
 */
export function useWebviewOverlay(open: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);

  // SiteNavigation lives in the root layout, so this installs the single
  // `niu123:bridge` listener on every page — even before any overlay opens —
  // which is what lets the app request the overlay state at any time.
  useEffect(() => {
    ensureWebviewBridgeListener();
  }, []);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const id = registerWebviewOverlay(() => onCloseRef.current());
    return () => unregisterWebviewOverlay(id);
  }, [open]);
}
