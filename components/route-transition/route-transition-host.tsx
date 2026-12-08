"use client";

import "./route-transition.css";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  clamp01,
  computeDashboardExitVisual,
  computeJourneyRevealVisual,
  dampProgress,
  normalizeWheelDelta,
  REVERSE_INTENT_THRESHOLD,
  ROUTE_TRANSITION_COMMIT_FORWARD,
  ROUTE_TRANSITION_COMMIT_REVERSE,
  ROUTE_TRANSITION_SCROLL_SPAN,
  type RouteTransitionPhase,
} from "@/lib/route-transition-math";

const DESKTOP_ELIGIBLE_QUERY = "(min-width: 1024px) and (pointer: fine)";
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const MOMENTUM_COOLDOWN_MS = 380;
const NAV_TIMEOUT_MS = 4_000;
const REVERSE_GESTURE_GAP_MS = 340;
export const ROUTE_TRANSITION_PROGRESS_EVENT = "niuren:rt-progress";

function hasBlockingOverlayOpen(): boolean {
  if (typeof document === "undefined") return true;
  return Boolean(
    document.querySelector(
      "dialog[open], .site-drawer-layer.is-visible, .time-machine-overlay, .comments-dialog-backdrop, .ranking-picker-backdrop, .ranking-share-backdrop",
    ),
  );
}

function isScrollableDescendant(target: EventTarget | null, deltaY: number): boolean {
  if (!(target instanceof HTMLElement)) return false;
  let el: HTMLElement | null = target;
  while (el && el !== document.body) {
    const style = getComputedStyle(el);
    const overflowY = style.overflowY;
    if ((overflowY === "auto" || overflowY === "scroll") && el.scrollHeight > el.clientHeight + 2) {
      if (deltaY > 0 && el.scrollTop + el.clientHeight < el.scrollHeight - 1) return true;
      if (deltaY < 0 && el.scrollTop > 1) return true;
    }
    el = el.parentElement;
  }
  return false;
}

export function RouteTransitionHost({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();

  const hostRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);

  const [hudState, setHudState] = useState<{
    active: boolean;
    phase: RouteTransitionPhase;
    percent: number;
    direction: "forward" | "reverse" | "none";
  }>({
    active: false,
    phase: "idle",
    percent: 0,
    direction: "none",
  });

  // Mutable animation & state-machine refs (zero React re-renders per RAF tick)
  const pathnameRef = useRef(pathname);
  const activeRef = useRef(false);
  const targetRef = useRef(0);
  const currentRef = useRef(0);
  const directionRef = useRef<"forward" | "reverse" | "none">("none");
  const phaseRef = useRef<RouteTransitionPhase>("idle");
  const pendingRouteRef = useRef<string | null>(null);
  const navTimeoutRef = useRef<number | null>(null);
  const cooldownUntilRef = useRef(0);
  const prefetchedJourneyRef = useRef(false);
  const prefetchedHomeRef = useRef(false);
  const reverseAccumRef = useRef(0);
  const lastReverseWheelAtRef = useRef(0);
  const rafIdRef = useRef(0);
  const lastFrameAtRef = useRef(0);
  const lastHudPercentRef = useRef(-1);
  const lastHudPhaseRef = useRef<RouteTransitionPhase>("idle");

  // Keep desktop /journey header inert & non-focusable while keeping DOM continuously mounted
  useEffect(() => {
    const syncHeaderInert = () => {
      const headerSlot = document.querySelector<HTMLElement>("[data-rt-header-slot]");
      if (!headerSlot) return;
      const isDesktop = window.matchMedia(DESKTOP_ELIGIBLE_QUERY).matches;
      const hideOnDesktopJourney = isDesktop && pathname === "/journey";
      headerSlot.inert = hideOnDesktopJourney;
      if (hideOnDesktopJourney) {
        headerSlot.setAttribute("aria-hidden", "true");
      } else {
        headerSlot.removeAttribute("aria-hidden");
      }
    };
    syncHeaderInert();
    const mq = window.matchMedia(DESKTOP_ELIGIBLE_QUERY);
    mq.addEventListener("change", syncHeaderInert);
    return () => mq.removeEventListener("change", syncHeaderInert);
  }, [pathname]);

  const emitProgressEvent = useCallback(
    (active: boolean, progress: number, reveal: number, phase: RouteTransitionPhase) => {
      if (typeof window === "undefined") return;
      window.dispatchEvent(
        new CustomEvent(ROUTE_TRANSITION_PROGRESS_EVENT, {
          detail: { active, progress, reveal, phase, pathname: pathnameRef.current },
        }),
      );
    },
    [],
  );

  const clearStageStyles = useCallback(() => {
    const stage = stageRef.current;
    const backdrop = backdropRef.current;
    const host = hostRef.current;
    const headerSlot = document.querySelector<HTMLElement>("[data-rt-header-slot]");
    if (stage) {
      stage.style.transform = "";
      stage.style.filter = "";
      stage.style.opacity = "";
      stage.style.clipPath = "";
      stage.style.removeProperty("--rt-reveal");
    }
    if (backdrop) {
      backdrop.style.opacity = "0";
    }
    if (headerSlot) {
      headerSlot.style.removeProperty("--rt-exit");
      delete headerSlot.dataset.rtHeaderExiting;
    }
    if (host) {
      host.dataset.rtMode = "idle";
      host.dataset.rtPhase = "idle";
      host.dataset.rtProgress = "0.000";
      host.dataset.rtDirection = "none";
    }
    emitProgressEvent(false, 0, 1, "idle");
  }, [emitProgressEvent]);

  const resetTransition = useCallback(
    (withCooldown = false) => {
      if (rafIdRef.current) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      if (navTimeoutRef.current !== null) {
        window.clearTimeout(navTimeoutRef.current);
        navTimeoutRef.current = null;
      }
      activeRef.current = false;
      targetRef.current = 0;
      currentRef.current = 0;
      directionRef.current = "none";
      phaseRef.current = "idle";
      pendingRouteRef.current = null;
      reverseAccumRef.current = 0;
      lastFrameAtRef.current = 0;
      lastHudPercentRef.current = -1;
      lastHudPhaseRef.current = "idle";
      if (withCooldown) {
        cooldownUntilRef.current = performance.now() + MOMENTUM_COOLDOWN_MS;
      }
      clearStageStyles();
      setHudState({ active: false, phase: "idle", percent: 0, direction: "none" });
    },
    [clearStageStyles],
  );

  const syncDomVisuals = useCallback(
    (progress: number, phase: RouteTransitionPhase) => {
      const host = hostRef.current;
      const stage = stageRef.current;
      const backdrop = backdropRef.current;
      const headerSlot = document.querySelector<HTMLElement>("[data-rt-header-slot]");
      if (!host || !stage || !backdrop) return;

      host.dataset.rtMode = activeRef.current ? "active" : "idle";
      host.dataset.rtPhase = phase;
      host.dataset.rtProgress = progress.toFixed(3);
      host.dataset.rtDirection = directionRef.current;

      const currentPath = pathnameRef.current;
      if (!activeRef.current || phase === "idle") {
        clearStageStyles();
        return;
      }

      if (phase === "committing") {
        backdrop.style.opacity = "0.94";
        stage.style.opacity = "0";
        stage.style.clipPath = "";
        if (headerSlot && currentPath === "/") {
          headerSlot.style.setProperty("--rt-exit", "1");
          headerSlot.dataset.rtHeaderExiting = "true";
        }
        emitProgressEvent(true, progress, 0, phase);
        return;
      }

      if (currentPath === "/") {
        const visual = computeDashboardExitVisual(progress);
        stage.style.clipPath = "";
        stage.style.transform = `scale(${visual.scale.toFixed(4)})`;
        stage.style.filter = visual.blurPx > 0.05 ? `blur(${visual.blurPx.toFixed(2)}px)` : "";
        stage.style.opacity = visual.opacity.toFixed(3);
        backdrop.style.opacity = visual.backdropOpacity.toFixed(3);
        if (headerSlot) {
          headerSlot.style.setProperty("--rt-exit", visual.exitRatio.toFixed(3));
          headerSlot.dataset.rtHeaderExiting = visual.exitRatio > 0.02 ? "true" : "false";
        }
        emitProgressEvent(true, progress, 0, phase);
      } else if (currentPath === "/journey") {
        const visual = computeJourneyRevealVisual(progress);
        stage.style.transform = "";
        stage.style.filter = "";
        stage.style.opacity = "1";
        stage.style.clipPath = visual.clipPath;
        stage.style.setProperty("--rt-reveal", visual.easedReveal.toFixed(4));
        backdrop.style.opacity = visual.backdropOpacity.toFixed(3);
        emitProgressEvent(true, progress, visual.easedReveal, phase);
      }

      const debugHudEnabled =
        typeof window !== "undefined" &&
        new URLSearchParams(window.location.search).get("rtDebug") === "1";
      if (debugHudEnabled) {
        const percent = Math.round(progress * 100);
        if (percent !== lastHudPercentRef.current || phase !== lastHudPhaseRef.current) {
          lastHudPercentRef.current = percent;
          lastHudPhaseRef.current = phase;
          setHudState({
            active: true,
            phase,
            percent,
            direction: directionRef.current,
          });
        }
      }
    },
    [clearStageStyles, emitProgressEvent],
  );

  const commitNavigation = useCallback(
    (destination: "/" | "/journey") => {
      if (pendingRouteRef.current === destination || pathnameRef.current === destination) return;
      pendingRouteRef.current = destination;
      phaseRef.current = "committing";
      syncDomVisuals(currentRef.current, "committing");

      if (navTimeoutRef.current !== null) {
        window.clearTimeout(navTimeoutRef.current);
      }
      navTimeoutRef.current = window.setTimeout(() => {
        resetTransition(true);
      }, NAV_TIMEOUT_MS);

      router.push(destination, { scroll: false });
    },
    [resetTransition, router, syncDomVisuals],
  );

  const startLoop = useCallback(() => {
    if (rafIdRef.current) return;
    lastFrameAtRef.current = performance.now();

    const tick = (now: number) => {
      rafIdRef.current = 0;
      if (!activeRef.current) return;

      const dtSeconds = (now - lastFrameAtRef.current) / 1000;
      lastFrameAtRef.current = now;

      const next = dampProgress(currentRef.current, targetRef.current, dtSeconds);
      currentRef.current = next;

      // Hysteresis route commit boundary (forward >= 0.35, reverse < 0.31)
      if (
        pathnameRef.current === "/" &&
        next >= ROUTE_TRANSITION_COMMIT_FORWARD &&
        pendingRouteRef.current !== "/journey"
      ) {
        commitNavigation("/journey");
      } else if (
        pathnameRef.current === "/journey" &&
        next < ROUTE_TRANSITION_COMMIT_REVERSE &&
        pendingRouteRef.current !== "/"
      ) {
        commitNavigation("/");
      }

      // Completion endpoints (only when user scrolled all the way to 0 or 1)
      if (pathnameRef.current === "/journey" && targetRef.current >= 0.999 && next >= 0.996) {
        resetTransition(true);
        window.scrollTo({ top: 0, behavior: "auto" });
        const heading = document.getElementById("journey-title");
        if (heading) {
          heading.setAttribute("tabindex", "-1");
          heading.focus({ preventScroll: true });
        }
        return;
      }

      if (pathnameRef.current === "/" && targetRef.current <= 0.001 && next <= 0.004) {
        resetTransition(true);
        return;
      }

      const activePhase: RouteTransitionPhase = pendingRouteRef.current
        ? "committing"
        : pathnameRef.current === "/journey"
          ? "journey-reveal"
          : "dashboard-exit";
      phaseRef.current = activePhase;
      syncDomVisuals(next, activePhase);

      if (Math.abs(targetRef.current - currentRef.current) >= 0.0004 || pendingRouteRef.current) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      }
    };

    rafIdRef.current = window.requestAnimationFrame(tick);
  }, [commitNavigation, resetTransition, syncDomVisuals]);

  // Synchronize with Next.js App Router pathname commits & external navigation
  useEffect(() => {
    const previousPath = pathnameRef.current;
    pathnameRef.current = pathname;

    if (previousPath === pathname) return;

    if (activeRef.current && pendingRouteRef.current === pathname) {
      if (navTimeoutRef.current !== null) {
        window.clearTimeout(navTimeoutRef.current);
        navTimeoutRef.current = null;
      }
      pendingRouteRef.current = null;
      window.scrollTo({ top: 0, behavior: "auto" });
      const nextPhase: RouteTransitionPhase =
        pathname === "/journey" ? "journey-reveal" : "dashboard-exit";
      phaseRef.current = nextPhase;
      syncDomVisuals(currentRef.current, nextPhase);
      startLoop();
      return;
    }

    resetTransition(false);
  }, [pathname, resetTransition, startLoop, syncDomVisuals]);

  // Main wheel controller + popstate / pageshow / resize safety cleanup
  useEffect(() => {
    const isDesktopEligible = () =>
      window.matchMedia(DESKTOP_ELIGIBLE_QUERY).matches &&
      !window.matchMedia(REDUCED_MOTION_QUERY).matches;

    const onWheel = (event: WheelEvent) => {
      const path = pathnameRef.current;
      if (path !== "/" && path !== "/journey") return;
      if (!isDesktopEligible()) return;
      if (event.ctrlKey || event.metaKey) return;
      if (hasBlockingOverlayOpen()) return;

      const now = performance.now();
      if (!activeRef.current && now < cooldownUntilRef.current) return;

      const deltaPx = normalizeWheelDelta(event.deltaY, event.deltaMode, window.innerHeight);
      if (Math.abs(deltaPx) < 0.25) return;

      if (!activeRef.current) {
        if (isScrollableDescendant(event.target, deltaPx)) return;

        if (path === "/") {
          if (deltaPx <= 0) return;
          const doc = document.documentElement;
          const atBottom = window.scrollY + window.innerHeight >= doc.scrollHeight - 4;
          if (!atBottom) return;

          event.preventDefault();
          activeRef.current = true;
          directionRef.current = "forward";
          currentRef.current = 0;
          targetRef.current = clamp01(deltaPx / ROUTE_TRANSITION_SCROLL_SPAN);
          phaseRef.current = "dashboard-exit";

          if (!prefetchedJourneyRef.current) {
            prefetchedJourneyRef.current = true;
            router.prefetch("/journey");
          }
          startLoop();
          return;
        }

        if (path === "/journey") {
          if (deltaPx >= 0) {
            reverseAccumRef.current = 0;
            return;
          }
          if (window.scrollY > 1) {
            reverseAccumRef.current = 0;
            return;
          }

          if (now - lastReverseWheelAtRef.current > REVERSE_GESTURE_GAP_MS) {
            reverseAccumRef.current = 0;
          }
          lastReverseWheelAtRef.current = now;
          reverseAccumRef.current += Math.abs(deltaPx);

          event.preventDefault();
          if (reverseAccumRef.current < REVERSE_INTENT_THRESHOLD) {
            return;
          }

          activeRef.current = true;
          directionRef.current = "reverse";
          currentRef.current = 0.99;
          const overflowPx = reverseAccumRef.current - REVERSE_INTENT_THRESHOLD;
          targetRef.current = clamp01(0.99 - Math.max(16, overflowPx) / ROUTE_TRANSITION_SCROLL_SPAN);
          phaseRef.current = "journey-reveal";
          reverseAccumRef.current = 0;

          if (!prefetchedHomeRef.current) {
            prefetchedHomeRef.current = true;
            router.prefetch("/");
          }
          startLoop();
          return;
        }
      }

      event.preventDefault();
      directionRef.current = deltaPx > 0 ? "forward" : "reverse";
      targetRef.current = clamp01(targetRef.current + deltaPx / ROUTE_TRANSITION_SCROLL_SPAN);

      if (targetRef.current >= 0.02 && !prefetchedJourneyRef.current) {
        prefetchedJourneyRef.current = true;
        router.prefetch("/journey");
      }
      if (targetRef.current <= 0.6 && !prefetchedHomeRef.current) {
        prefetchedHomeRef.current = true;
        router.prefetch("/");
      }

      startLoop();
    };

    const onPopState = () => {
      if (activeRef.current) {
        resetTransition(false);
      }
    };

    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        resetTransition(false);
      }
    };

    const onResize = () => {
      if (activeRef.current && !isDesktopEligible()) {
        resetTransition(false);
      }
    };

    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("popstate", onPopState);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("resize", onResize);

    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("resize", onResize);
      resetTransition(false);
    };
  }, [resetTransition, router, startLoop]);

  return (
    <div
      ref={hostRef}
      data-rt-host
      data-rt-mode="idle"
      data-rt-phase="idle"
      data-rt-progress="0.000"
      data-rt-direction="none"
    >
      <div ref={backdropRef} data-rt-backdrop aria-hidden="true" />
      <div ref={stageRef} data-rt-stage>
        {children}
      </div>
      {hudState.active ? (
        <div data-rt-hud role="status" aria-live="polite">
          <span>
            {hudState.direction === "reverse" ? "返回首页看板" : "进入户外回忆世界"} ·{" "}
            {hudState.percent}%
          </span>
          <span data-rt-hud-bar aria-hidden="true">
            <span data-rt-hud-fill style={{ width: `${hudState.percent}%` }} />
          </span>
        </div>
      ) : null}
    </div>
  );
}
