"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { TimelinePreview } from "@/lib/timeline-time-machine";

// This component is lightweight; the renderer and Three.js are only imported
// from the mounted overlay after a user actually starts a journey.
export function TimeMachineFlightScene({ clock, dates, previews, onReady }: {
  clock: RefObject<number>;
  dates: string[];
  previews: TimelinePreview[];
  onReady?: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [mode, setMode] = useState("fallback");
  const readyRef = useRef(false);
  useEffect(() => {
    let cancelled = false;
    let release: (() => void) | undefined;
    const ready = () => {
      if (cancelled || readyRef.current) return;
      readyRef.current = true;
      onReady?.();
    };
    const fail = () => { if (!cancelled) { setMode("fallback"); ready(); } };
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Keep the first launch frames on the light CSS fallback: compiling the
    // WebGL scene here must not delay the launch glow or the cancel button.
    const boot = window.setTimeout(() => {
      import("@/lib/time-machine-tunnel-scene").then(({ createTimeTunnel }) => {
        if (cancelled) return;
        try {
          release = createTimeTunnel(canvas, () => clock.current / 1000, dates, previews, fail);
          setMode("webgl");
          ready();
        } catch { fail(); }
      }).catch(fail);
    }, 320);
    return () => { cancelled = true; window.clearTimeout(boot); release?.(); };
  }, [clock, dates, previews, onReady]);
  return (
    <div className="tm-flight-scene" data-graphics={mode} aria-hidden="true">
      <div className="tm-flight-fallback">
        <div className="tm-fallback-ribbon tm-fallback-ribbon-a" />
        <div className="tm-fallback-ribbon tm-fallback-ribbon-b" />
        <div className="tm-fallback-ribbon tm-fallback-ribbon-c" />
        <span className="tm-fallback-star">✦</span>
      </div>
      <canvas ref={canvasRef} className="tm-flight-canvas" />
    </div>
  );
}
