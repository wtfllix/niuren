"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TimeMachineOverlay } from "@/components/time-machine-overlay";
import styles from "@/components/timeline-time-machine.module.css";
import {
  pickNextTimelineVideo,
  type TimeMachineSession,
  type TimelinePreview,
  type TimelineVideoTarget,
} from "@/lib/timeline-time-machine";

const LAST_VIDEO_KEY = "home-time-machine-last-video";

export function TimelineTimeMachine({ targets }: { targets: TimelineVideoTarget[] }) {
  const [target, setTarget] = useState<TimelineVideoTarget | null>(null);
  const [origin, setOrigin] = useState<{ x: number; y: number } | null>(null);
  const [launching, setLaunching] = useState(false);
  const [message, setMessage] = useState("");
  // Bumping the run id remounts the overlay, which replays the full flight and
  // tears down the previous clock, countdown and WebGL scene.
  const [run, setRun] = useState(0);
  const previousId = useRef<string | undefined>(undefined);
  // Session-only memory: every video rides once before the cycle restarts, and
  // the record disappears when the time machine closes.
  const session = useRef<TimeMachineSession>({ seen: new Set<string>() });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const opening = useRef(false);
  const switching = useRef(false);
  const launchTimer = useRef(0);

  // Real covers from other timeline videos decorate the tunnel films. They are
  // never presented as the selected video and missing covers stay blank.
  const previews = useMemo<TimelinePreview[]>(() => {
    if (!target) return [];
    const start = targets.findIndex((item) => item.videoId === target.videoId);
    if (start < 0) return [];
    const seen = new Set([target.videoId]);
    const result: TimelinePreview[] = [];
    for (let step = 1; step <= targets.length && result.length < 3; step += 1) {
      const candidate = targets[(start + step * 2) % targets.length];
      if (!candidate.coverImage || seen.has(candidate.videoId)) continue;
      seen.add(candidate.videoId);
      result.push({ videoId: candidate.videoId, coverImage: candidate.coverImage, date: candidate.nodeDate });
    }
    return result;
  }, [target, targets]);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(""), 4000);
    return () => window.clearTimeout(timer);
  }, [message]);
  useEffect(() => () => window.clearTimeout(launchTimer.current), []);

  const close = useCallback(() => {
    opening.current = false;
    window.clearTimeout(launchTimer.current);
    setLaunching(false);
    setTarget(null);
    session.current.seen.clear();
    window.requestAnimationFrame(() => buttonRef.current?.focus({ preventScroll: true }));
  }, []);

  const drawNext = useCallback(() => {
    const picked = pickNextTimelineVideo(targets, session.current, previousId.current);
    if (!picked) return null;
    previousId.current = picked.videoId;
    try { sessionStorage.setItem(LAST_VIDEO_KEY, picked.videoId); }
    catch { /* The transition does not depend on session storage. */ }
    return picked;
  }, [targets]);

  function travel() {
    if (opening.current || target || buttonRef.current?.inert) return;
    const rect = buttonRef.current?.getBoundingClientRect();
    setOrigin(rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null);
    let lastVideoId = previousId.current;
    try { lastVideoId = sessionStorage.getItem(LAST_VIDEO_KEY) ?? lastVideoId; }
    catch { /* Storage may be unavailable; the in-memory fallback still works. */ }
    previousId.current = lastVideoId;
    const picked = drawNext();
    if (!picked) {
      setMessage("时光机暂时没有找到可播放的回忆");
      return;
    }
    opening.current = true;
    setLaunching(true);
    window.clearTimeout(launchTimer.current);
    launchTimer.current = window.setTimeout(() => setLaunching(false), 700);
    setMessage("");
    setTarget(picked);
    setRun((value) => value + 1);
  }

  const continueTravel = useCallback(() => {
    if (!target || switching.current) return;
    // One draw per click: a rapid second click is ignored instead of starting a
    // second flight or leaving a duplicate countdown behind.
    switching.current = true;
    window.requestAnimationFrame(() => { switching.current = false; });
    const picked = drawNext();
    if (!picked) {
      setMessage("时光机暂时没有找到可播放的回忆");
      return;
    }
    setMessage("");
    setTarget(picked);
    setRun((value) => value + 1);
  }, [drawNext, target]);

  return (
    <div className={`home-time-machine ${styles.root}`}>
      <button
        ref={buttonRef}
        className={`time-machine-button ${styles.button}${launching ? " is-launching" : ""}`}
        type="button"
        onClick={travel}
        aria-haspopup="dialog"
        aria-expanded={target !== null}
        aria-label="时光机：随机穿越，发现一段牛棚回忆"
      >
        <span className={styles.surface}>
          <Image
            className={`time-machine-image ${styles.image}`}
            src="/images/home-time-machine-dream.png"
            alt=""
            width={2172}
            height={724}
            sizes="(max-width: 514px) calc(100vw - 32px), (max-width: 820px) 482px, 426px"
          />
        </span>
      </button>
      <div className={message ? "time-machine-toast" : "time-machine-status"} role="status" aria-live="polite">{message}</div>
      {target ? (
        <TimeMachineOverlay
          key={run}
          target={target}
          previews={previews}
          origin={origin}
          onCancel={close}
          onContinue={continueTravel}
        />
      ) : null}
    </div>
  );
}
