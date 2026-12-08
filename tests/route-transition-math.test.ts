import { describe, expect, it } from "vitest";
import {
  computeDashboardExitVisual,
  computeJourneyRevealVisual,
  dampProgress,
  expoEaseOut,
  normalizeWheelDelta,
  ROUTE_TRANSITION_COMMIT,
} from "@/lib/route-transition-math";

describe("route-transition-math", () => {
  it("normalizes pixel, line, and page wheel deltas and clamps bursts", () => {
    expect(normalizeWheelDelta(40, 0)).toBe(40);
    expect(normalizeWheelDelta(3, 1)).toBe(48);
    expect(normalizeWheelDelta(1, 2, 810)).toBe(120);
    expect(normalizeWheelDelta(-500, 0)).toBe(-120);
  });

  it("computes Expo Ease-Out monotonically from 0 to 1", () => {
    expect(expoEaseOut(0)).toBe(0);
    expect(expoEaseOut(1)).toBe(1);
    const quarter = expoEaseOut(0.25);
    const half = expoEaseOut(0.5);
    expect(quarter).toBeGreaterThan(0.75);
    expect(half).toBeGreaterThan(quarter);
    expect(half).toBeLessThan(1);
  });

  it("damps progress smoothly toward target without overshooting", () => {
    const step1 = dampProgress(0, 0.5, 0.016);
    expect(step1).toBeGreaterThan(0);
    expect(step1).toBeLessThan(0.5);
    expect(dampProgress(0.4998, 0.5, 0.016)).toBe(0.5);
  });

  it("scales and blurs Dashboard during 0% to 35% exit", () => {
    const start = computeDashboardExitVisual(0);
    const end = computeDashboardExitVisual(ROUTE_TRANSITION_COMMIT);
    expect(start.scale).toBe(1);
    expect(start.blurPx).toBe(0);
    expect(end.scale).toBeCloseTo(0.945, 4);
    expect(end.blurPx).toBeCloseTo(6, 4);
    expect(end.opacity).toBeCloseTo(0.72, 4);
  });

  it("reveals Journey with dynamic rounded clip-path during 35% to 100%", () => {
    const start = computeJourneyRevealVisual(ROUTE_TRANSITION_COMMIT);
    const mid = computeJourneyRevealVisual(0.55);
    const end = computeJourneyRevealVisual(1);
    expect(start.topInsetPct).toBe(68);
    expect(start.radiusPx).toBe(40);
    expect(mid.topInsetPct).toBeLessThan(start.topInsetPct);
    expect(mid.topInsetPct).toBeGreaterThan(0);
    expect(end.topInsetPct).toBe(0);
    expect(end.radiusPx).toBe(0);
    expect(end.clipPath).toContain("inset(0vh 0% 0% 0% round 0px 0px 0px 0px)");
  });
});
