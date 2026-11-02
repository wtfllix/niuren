"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { pickTimelineVideo, type TimelineVideoTarget } from "@/lib/timeline-time-machine";

export function TimelineTimeMachine({ targets }: { targets: TimelineVideoTarget[] }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const previousId = useRef<string | undefined>(undefined);
  const locked = useRef(false);
  const frame = useRef(0);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(""), 4000);
    return () => window.clearTimeout(timer);
  }, [message]);

  function travel() {
    if (locked.current || buttonRef.current?.inert) return;
    locked.current = true;
    setBusy(true);
    setMessage("");
    frame.current = requestAnimationFrame(() => {
      try {
        if (buttonRef.current?.inert) return;
        let lastVideoId = previousId.current;
        try { lastVideoId = sessionStorage.getItem("home-time-machine-last-video") ?? lastVideoId; }
        catch { /* Storage may be unavailable; the in-memory fallback still works. */ }
        const target = pickTimelineVideo(targets, lastVideoId);
        if (!target) {
          setMessage("时光机暂时没有找到可播放的回忆");
          return;
        }
        previousId.current = target.videoId;
        try { sessionStorage.setItem("home-time-machine-last-video", target.videoId); }
        catch { /* Navigation does not depend on session storage. */ }
        window.location.assign(target.bilibiliUrl);
      } catch {
        setMessage("时光机暂时无法启动，请稍后重试");
      } finally {
        locked.current = false;
        setBusy(false);
      }
    });
  }

  return (
    <div className="home-time-machine">
      <button ref={buttonRef} className="time-machine-button" type="button" onClick={travel} disabled={busy} aria-busy={busy} aria-label={busy ? "时光机出发中" : "时光机：随机穿越，发现一段牛棚回忆"}>
        <Image
          className="time-machine-image"
          src="/images/home-time-machine-dream.png"
          alt=""
          width={2172}
          height={724}
          sizes="(max-width: 514px) calc(100vw - 32px), (max-width: 820px) 482px, 426px"
        />
      </button>
      <div className={message ? "time-machine-toast" : "time-machine-status"} role="status" aria-live="polite">{message}</div>
    </div>
  );
}
