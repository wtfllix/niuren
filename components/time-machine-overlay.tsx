"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { PlayIcon, ShuffleIcon } from "@/components/icons";
import { TimeMachineFlightScene } from "@/components/time-machine-flight-scene";
import { formatDate } from "@/lib/format";
import { flightPhaseAt, pilotPoseAt, pilotViewFor, PILOT_ASSETS, FLIGHT_REVEAL_MS, FLIGHT_READY_MS, type FlightPhase } from "@/lib/time-machine-flight";
import { TIME_MACHINE_COUNTDOWN_MS, timeMachineSecondsLeft, type TimelinePreview, type TimelineVideoTarget } from "@/lib/timeline-time-machine";

const NAV_FALLBACK_MS = 1800;
const PHASE_COPY: Record<FlightPhase, string> = {
  loading: "牛崽正在系好围巾…", startup: "坐好扶稳，牛崽准备出发！", accelerate: "推进器启动——出发！",
  tunnel: "跟紧牛崽，穿过时间的褶皱", arrival: "慢一点，我们的回忆到了", reveal: "这段回忆，送给你", ready: "这段回忆，送给你",
};

// Decode the exact URLs used by the pilot layer, with a bounded wait. An image
// or network failure skips the flight, leaving the real video card usable.
async function preparePilotAssets() {
  let timer = 0;
  const images = PILOT_ASSETS.map((src) => {
    const image = new window.Image(); image.src = src;
    return image.decode().then(() => true, () => false);
  });
  try {
    return await Promise.race([
      Promise.all(images).then((values) => values.every(Boolean)),
      new Promise<boolean>((resolve) => { timer = window.setTimeout(() => resolve(false), 1800); }),
    ]);
  } finally { window.clearTimeout(timer); }
}

export function TimeMachineOverlay({ target, previews, origin, onCancel, onContinue }: {
  target: TimelineVideoTarget;
  previews: TimelinePreview[];
  origin: { x: number; y: number } | null;
  onCancel: () => void;
  onContinue: () => void;
}) {
  const [phase, setPhase] = useState<FlightPhase>("loading");
  const [seconds, setSeconds] = useState(3);
  const [coverFailed, setCoverFailed] = useState(false);
  const [navFailed, setNavFailed] = useState(false);
  const [simplified, setSimplified] = useState(false);
  const [sceneEnabled, setSceneEnabled] = useState(false);
  // `paused` follows tab visibility; `userPaused` is the explicit pause chosen
  // by tapping the backdrop. Both freeze the trip, but only one is announced.
  const [paused, setPaused] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [navigating, setNavigating] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const pilotRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLSpanElement>(null);
  const fallbackTimer = useRef(0);
  const elapsed = useRef(0);
  const active = useRef(true);
  const navigated = useRef(false);
  // Mirrors `userPaused` so an already-scheduled countdown tick cannot navigate
  // between the pause click and React's next render.
  const pausedRef = useRef(false);
  const phaseRef = useRef<FlightPhase>("loading");
  const sceneBootedRef = useRef(false);
  const handleSceneReady = useCallback(() => { sceneBootedRef.current = true; }, []);
  const dates = useMemo(() => [...new Set([target.nodeDate, ...previews.map((preview) => preview.date)])].slice(0, 3), [target.nodeDate, previews]);
  const nodeDate = formatDate(target.nodeDate);

  const navigate = useCallback(() => {
    if (!active.current || navigated.current) return;
    navigated.current = true;
    setNavigating(true);
    try { window.location.assign(target.bilibiliUrl); }
    catch { setNavigating(false); setNavFailed(true); return; }
    fallbackTimer.current = window.setTimeout(() => {
      if (!active.current) return;
      setNavigating(false);
      setNavFailed(true);
    }, NAV_FALLBACK_MS);
  }, [target.bilibiliUrl]);

  const cancel = useCallback(() => { active.current = false; pausedRef.current = false; onCancel(); }, [onCancel]);

  // Explicit pause is only meaningful once the result is on screen. It keeps the
  // card readable and freezes the automatic exit until the rider decides.
  const pauseNavigation = useCallback(() => {
    if (!active.current || navigated.current || pausedRef.current) return;
    if (phaseRef.current !== "ready" && phaseRef.current !== "reveal") return;
    pausedRef.current = true;
    setUserPaused(true);
  }, []);

  const resumeNavigation = useCallback(() => {
    if (!active.current || navigated.current || !pausedRef.current) return;
    pausedRef.current = false;
    setUserPaused(false);
  }, []);

  // Continuing re-rolls the next memory. The parent remounts this overlay, so
  // every old timer, observer and WebGL resource is torn down by the cleanup.
  const continueTravel = useCallback(() => {
    if (!active.current) return;
    active.current = false;
    pausedRef.current = false;
    window.clearTimeout(fallbackTimer.current);
    onContinue();
  }, [onContinue]);

  // Only the backdrop listens: a real card, link or control never pauses, and
  // pointer events cover mouse and touch without double firing.
  const handleBackdropPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const source = event.target;
    if (source instanceof Element && source.closest(".tm-card, button, a, [role='button']")) return;
    pauseNavigation();
  }, [pauseNavigation]);

  useEffect(() => {
    active.current = true;
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = "hidden";
    const focusFrame = requestAnimationFrame(() => cancelRef.current?.focus({ preventScroll: true }));
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let disposed = false;
    let frame = 0;
    let last = 0;
    const changePhase = (next: FlightPhase) => {
      if (phaseRef.current !== next) { phaseRef.current = next; setPhase(next); }
    };
    const visibility = () => { last = performance.now(); setPaused(document.hidden); };
    const reduce = () => {
      if (motion.matches && phaseRef.current !== "ready") {
        setSimplified(true); elapsed.current = Math.max(elapsed.current, FLIGHT_REVEAL_MS); changePhase("reveal");
      }
    };
    const advance = (now: number) => {
      if (disposed || !active.current) return;
      if (last && !document.hidden) elapsed.current += Math.min(80, Math.max(0, now - last));
      last = now;
      changePhase(flightPhaseAt(elapsed.current));
      const pilot = pilotRef.current;
      if (pilot) {
        const pose = pilotPoseAt(elapsed.current);
        pilot.style.transform = `translate3d(${pose.x}vw, ${pose.y}vh, 0) scale(${pose.scale}) rotate(${pose.rotate}deg)`;
        pilot.style.opacity = String(pose.opacity);
      }
      if (elapsed.current < FLIGHT_READY_MS) frame = requestAnimationFrame(advance);
    };
    let watchdog = 0;
    const armWatchdog = () => {
      window.clearTimeout(watchdog);
      // Defensive escape hatch for a broken animation driver. This only reveals
      // the card, never navigates or removes the always-available cancel action.
      watchdog = window.setTimeout(() => {
        if (active.current && phaseRef.current !== "ready") {
          setSimplified(true); elapsed.current = FLIGHT_REVEAL_MS; changePhase("reveal");
          cancelAnimationFrame(frame); last = performance.now(); frame = requestAnimationFrame(advance);
        }
      }, 12000);
    };
    const start = async () => {
      setSceneEnabled(!motion.matches);
      const prepared = motion.matches ? false : await preparePilotAssets();
      if (disposed || !active.current) return;
      const skip = motion.matches || !prepared;
      if (!skip) {
        // Do not start the 6s clock while the WebGL scene is still compiling:
        // a long first frame would otherwise consume the journey in one tick.
        const deadline = performance.now() + 4000;
        while (!sceneBootedRef.current && !disposed && active.current && performance.now() < deadline) {
          await new Promise<void>((resolve) => { window.setTimeout(resolve, 50); });
        }
      }
      if (disposed || !active.current) return;
      setSimplified(skip);
      elapsed.current = skip ? FLIGHT_REVEAL_MS : 0;
      changePhase(skip ? "reveal" : "startup");
      last = performance.now(); frame = requestAnimationFrame(advance);
      armWatchdog();
    };
    void start();
    document.addEventListener("visibilitychange", visibility);
    motion.addEventListener("change", reduce);
    return () => {
      disposed = true; active.current = false;
      cancelAnimationFrame(frame); cancelAnimationFrame(focusFrame);
      clearTimeout(watchdog); clearTimeout(fallbackTimer.current);
      document.removeEventListener("visibilitychange", visibility); motion.removeEventListener("change", reduce);
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected && !previousFocus.inert) previousFocus.focus({ preventScroll: true });
    };
  }, []);

  // Only visible time after the card's 500ms entrance belongs to the countdown.
  // Progress is a local DOM write; React renders just the displayed seconds.
  // A paused ride stops the interval and never restarts on its own: leaving the
  // paused state re-runs this effect with a fresh 3s deadline.
  useEffect(() => {
    if (phase !== "ready" || userPaused) return;
    let remaining = TIME_MACHINE_COUNTDOWN_MS;
    let deadline = 0;
    let interval = 0;
    let lastSecond = -1;
    const stop = () => { clearInterval(interval); interval = 0; };
    const tick = () => {
      if (!active.current || navigated.current || pausedRef.current) { stop(); return; }
      remaining = Math.max(0, deadline - performance.now());
      const second = timeMachineSecondsLeft(remaining);
      if (second !== lastSecond) { lastSecond = second; setSeconds(second); }
      if (progressRef.current) progressRef.current.style.transform = `scaleX(${remaining / TIME_MACHINE_COUNTDOWN_MS})`;
      if (remaining <= 0) { stop(); navigate(); }
    };
    const resume = () => {
      if (document.hidden || navigated.current || !active.current || pausedRef.current) return;
      deadline = performance.now() + remaining; tick();
      if (remaining > 0) interval = window.setInterval(tick, 80);
    };
    const visibility = () => {
      if (document.hidden) {
        if (interval) remaining = Math.max(0, deadline - performance.now());
        stop();
      } else { stop(); resume(); }
    };
    remaining = TIME_MACHINE_COUNTDOWN_MS;
    deadline = performance.now() + remaining;
    if (progressRef.current) progressRef.current.style.transform = "scaleX(1)";
    resume(); document.addEventListener("visibilitychange", visibility);
    return () => { stop(); document.removeEventListener("visibilitychange", visibility); };
  }, [phase, userPaused, navigate]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); cancel(); return; }
      if (event.key !== "Tab") return;
      const focusable = Array.from(overlayRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') ?? []);
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [cancel]);

  if (typeof document === "undefined") return null;
  const arrived = phase === "arrival" || phase === "reveal" || phase === "ready";
  const cardVisible = phase === "reveal" || phase === "ready";
  const flying = !simplified && phase !== "loading" && phase !== "ready";
  // Derived interaction state: the flight phases stay the single source of
  // truth, this only names the result-stage state for UI and tests.
  const interactionState = userPaused
    ? "paused"
    : navigating
      ? "navigating"
      : phase === "ready"
        ? "countdown"
        : phase === "reveal"
          ? "revealing"
          : "traveling";

  const originStyle = origin ? ({
    "--tm-origin-x": `${origin.x}px`,
    "--tm-origin-y": `${origin.y}px`,
  } as CSSProperties) : undefined;

  return createPortal(
    <div ref={overlayRef} className="time-machine-overlay tm-v4" data-phase={phase} data-state={interactionState} data-simplified={simplified} data-paused={paused || userPaused} style={originStyle} role="dialog" aria-modal="true" aria-label="牛崽驾驶时光机">
      <span className="tm-launch-glow" aria-hidden="true" />
      <div className="tm-screen" onPointerDown={handleBackdropPointerDown}>
        {sceneEnabled && !simplified && phase !== "ready" ? <TimeMachineFlightScene clock={elapsed} dates={dates} previews={previews} onReady={handleSceneReady} /> : null}
        <div className="tm-arrival-gate" aria-hidden="true" />
        {cardVisible ? (
          <div className="tm-result-atmosphere" aria-hidden="true">
            <span className="tm-mote tm-mote-a" />
            <span className="tm-mote tm-mote-b" />
            <span className="tm-mote tm-mote-c" />
            <span className="tm-mote tm-mote-d" />
          </div>
        ) : null}
      {flying ? (
        <div ref={pilotRef} className="tm-pilot-flight" aria-hidden="true">
          <div className="tm-pilot-thrust" />
          <div className="tm-pilot-bob">
            {(["front", "back", "fly"] as const).map((view) => (
              <Image
                key={view}
                className="tm-pilot-image"
                src={`/images/time-machine/time-machine-${view}.webp`}
                data-active={pilotViewFor(phase) === view}
                alt=""
                width={1024}
                height={1024}
                unoptimized
              />
            ))}
          </div>
          <div className="tm-pilot-streak tm-pilot-streak-a" /><div className="tm-pilot-streak tm-pilot-streak-b" />
        </div>
      ) : null}
      {!arrived ? <div className="tm-flight-intro"><p className="tm-kicker">三千牛棚 · 牛崽领航</p><p className="tm-flight-caption">{PHASE_COPY[phase]}</p><span>坐好扶稳，下一站回忆！</span></div> : null}
      {arrived ? (
        <div className="time-machine-stage">
          <header className="tm-heading-block">
            <p className="tm-kicker">三千牛棚 · 时光机</p>
            <h2 className="tm-heading">
              <span className="tm-heading-lead">你被传送到了</span>
              <strong className="tm-heading-date">{nodeDate}</strong>
              <span className="tm-heading-tail">节点！</span>
            </h2>
            {target.nodeTitle.trim() ? <p className="tm-node-name">{target.nodeTitle}</p> : null}
          </header>
          {cardVisible ? (
            <a className="tm-card" href={target.bilibiliUrl} onClick={(event) => { event.preventDefault(); navigate(); }} aria-label={`立即前往 B 站观看：${target.title}`}>
              <span className="tm-card-cover">
                {target.coverImage && !coverFailed ? <Image className="tm-cover-img" src={target.coverImage} alt="" fill priority sizes="(max-width: 520px) 86vw, 430px" onError={() => setCoverFailed(true)} /> : <span className="tm-cover-fallback" aria-hidden="true"><span>三千牛棚</span><strong>时光胶片</strong></span>}
                <span className="tm-card-shade" /><span className="tm-card-play" aria-hidden="true"><PlayIcon /></span>
              </span>
              <span className="tm-card-body"><span className="tm-card-meta">{nodeDate} · Bilibili</span><span className="tm-card-title">{target.title}</span></span>
            </a>
          ) : null}
          {cardVisible ? (
            <div className="tm-countdown" data-paused={userPaused} aria-hidden={phase !== "ready"}>
              {navFailed
                ? <p className="tm-countdown-text tm-countdown-failed">自动跳转未成功，<a href={target.bilibiliUrl}>前往 B 站</a></p>
                : userPaused
                  ? <p className="tm-countdown-text">已暂停自动跳转</p>
                  : <p className="tm-countdown-text">{seconds} 秒后带你前往 B 站观看…</p>}
              <span className="tm-progress" aria-hidden="true"><span ref={progressRef} className="tm-progress-fill" /></span>
            </div>
          ) : null}
          {cardVisible ? (
            <div className="tm-actions">
              {userPaused ? (
                <button className="tm-action tm-action-secondary" type="button" onClick={resumeNavigation}>继续跳转</button>
              ) : null}
              <button className="tm-action tm-action-primary" type="button" onClick={continueTravel} disabled={navigating}>
                <ShuffleIcon />
                继续穿越
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      </div>
      <button ref={cancelRef} className="tm-cancel" type="button" onClick={cancel}>× 取消穿越</button>
      <p className="sr-only" role="status" aria-live="polite">
        {cardVisible
          ? userPaused
            ? "已暂停自动跳转，可继续跳转、继续穿越或观看视频"
            : `已抵达${nodeDate}，视频卡片展示后3秒前往B站，可取消穿越`
          : PHASE_COPY[phase]}
      </p>
    </div>, document.body,
  );
}
