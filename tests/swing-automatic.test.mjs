import { describe, expect, it } from "vitest";
import { AutomaticSwing } from "../public/games/swing/automatic.js";
import { Swing } from "../public/games/swing/physics.js";

describe("automatic swing speed", () => {
  it.each([30, 60, 120])("changes speed smoothly over time at %i fps", (fps) => {
    const automatic = new AutomaticSwing(() => .5);
    const speeds = [];
    for (let frame = 0; frame < fps * 20; frame++) {
      const previous = automatic.speed;
      automatic.step(1 / fps);
      speeds.push(automatic.speed);
      expect(automatic.speed).toBeGreaterThanOrEqual(1.2);
      expect(automatic.speed).toBeLessThanOrEqual(4.6);
      expect(Math.abs(automatic.speed - previous)).toBeLessThan(6 / fps);
    }
    expect(Math.max(...speeds) - Math.min(...speeds)).toBeGreaterThan(1);
  });

  it("uses new random targets and intervals without jumping to the target speed", () => {
    const values = [0, .1, .2, .9, .8];
    const automatic = new AutomaticSwing(() => values.shift() ?? .5);
    automatic.reset(Math.PI);
    const initialSpeed = automatic.speed;
    automatic.step(1 / 60);
    const firstTarget = automatic.targetSpeed;
    const firstInterval = automatic.remaining;
    expect(automatic.speed).not.toBe(firstTarget);
    expect(Math.abs(firstTarget - initialSpeed)).toBeGreaterThanOrEqual(.7);
    expect(firstInterval).toBeGreaterThanOrEqual(2);
    expect(firstInterval).toBeLessThanOrEqual(5);
    expect(automatic.phase).toBeGreaterThan(Math.PI);
    while (automatic.remaining > 1 / 60) automatic.step(1 / 60);
    automatic.step(1 / 60);
    expect(automatic.targetSpeed).not.toBe(firstTarget);
    expect(automatic.remaining).not.toBe(firstInterval);
  });

  it("keeps the current automatic velocity when released into the rope simulation", () => {
    const automatic = new AutomaticSwing(() => .9);
    const swing = new Swing(390, 844);
    for (let frame = 0; frame < 600; frame++) {
      automatic.step(1 / 60);
      swing.demonstrate(automatic.phase, automatic.speed);
    }
    const speed = swing.speed;
    swing.step(1 / 60);
    expect(Number.isFinite(swing.speed)).toBe(true);
    expect(swing.speed).toBeGreaterThan(0);
    expect(Math.abs(swing.speed - speed)).toBeLessThan(1);
  });
});
