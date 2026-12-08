export const ROUTE_TRANSITION_COMMIT = 0.35;
export const ROUTE_TRANSITION_COMMIT_FORWARD = 0.35;
// Hysteresis threshold for reverse transition (/journey -> /) to prevent
// rapid oscillation or duplicate router.push calls near 35%.
export const ROUTE_TRANSITION_COMMIT_REVERSE = 0.31;
export const ROUTE_TRANSITION_SCROLL_SPAN = 960;
export const REVERSE_INTENT_THRESHOLD = 90;

export type RouteTransitionPhase =
  | "idle"
  | "dashboard-exit"
  | "committing"
  | "journey-reveal";

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/**
 * Expo Ease-Out curve: 1 - 2^(-10t) for t in [0, 1].
 */
export function expoEaseOut(t: number): number {
  const clamped = clamp01(t);
  if (clamped >= 1) return 1;
  if (clamped <= 0) return 0;
  return 1 - Math.pow(2, -10 * clamped);
}

/**
 * Normalizes wheel / trackpad deltaY across pixel, line, and page modes,
 * clamping extreme bursts so trackpads and notched mice feel consistent.
 */
export function normalizeWheelDelta(
  deltaY: number,
  deltaMode: number,
  viewportHeight = 810,
): number {
  let px = deltaY;
  if (deltaMode === 1) {
    px = deltaY * 16;
  } else if (deltaMode === 2) {
    px = deltaY * viewportHeight * 0.8;
  }
  return Math.max(-120, Math.min(120, px));
}

/**
 * Frame-rate independent exponential damping step (Lenis-style).
 */
export function dampProgress(
  current: number,
  target: number,
  dtSeconds: number,
  lambda = 12,
): number {
  const dt = Math.min(0.05, Math.max(0.001, dtSeconds));
  const factor = 1 - Math.exp(-lambda * dt);
  const next = current + (target - current) * factor;
  if (Math.abs(target - next) < 0.0004) return target;
  return clamp01(next);
}

export type DashboardExitVisual = {
  exitRatio: number;
  scale: number;
  blurPx: number;
  opacity: number;
  backdropOpacity: number;
};

/**
 * Computes 0% -> 35% Dashboard exit transform/blur/opacity.
 */
export function computeDashboardExitVisual(progress: number): DashboardExitVisual {
  const exitRatio = clamp01(progress / ROUTE_TRANSITION_COMMIT_FORWARD);
  const eased = 1 - Math.pow(1 - exitRatio, 2);
  return {
    exitRatio,
    scale: 1 - eased * 0.055,
    blurPx: eased * 6,
    opacity: 1 - eased * 0.28,
    backdropOpacity: eased * 0.88,
  };
}

export type JourneyRevealVisual = {
  rawReveal: number;
  easedReveal: number;
  topInsetPct: number;
  sideInsetPct: number;
  radiusPx: number;
  clipPath: string;
  backdropOpacity: number;
};

/**
 * Computes 35% -> 100% Journey dynamic rounded clip-path reveal with Expo Ease-Out.
 * Uses viewport-relative vh for top inset so tall pages (~8500px) reveal inside the viewport.
 */
export function computeJourneyRevealVisual(progress: number): JourneyRevealVisual {
  const rawReveal = clamp01(
    (progress - ROUTE_TRANSITION_COMMIT_FORWARD) / (1 - ROUTE_TRANSITION_COMMIT_FORWARD),
  );
  const easedReveal = expoEaseOut(rawReveal);
  const remaining = 1 - easedReveal;
  const topInsetPct = +(remaining * 68).toFixed(2);
  const sideInsetPct = +(remaining * 7).toFixed(2);
  const radiusPx = +(remaining * 40).toFixed(1);
  return {
    rawReveal,
    easedReveal,
    topInsetPct,
    sideInsetPct,
    radiusPx,
    clipPath: `inset(${topInsetPct}vh ${sideInsetPct}% 0% ${sideInsetPct}% round ${radiusPx}px ${radiusPx}px 0px 0px)`,
    backdropOpacity: +(Math.max(0, 0.88 * (1 - easedReveal * 0.85))).toFixed(3),
  };
}
