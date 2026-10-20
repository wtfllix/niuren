import { describe, expect, it } from "vitest";
import { Swing } from "../public/games/swing/physics.js";

describe("swing rope simulation", () => {
  it.each([30, 60, 120])("stays finite and on screen during fast input and release at %i fps", (fps) => {
    const swing = new Swing(320, 568);
    for (let frame = 0; frame < fps * 20; frame++) {
      const time = frame / fps;
      if (time < 10) swing.aim(160 + 450 * Math.cos(time * 20), 230 + 450 * Math.sin(time * 20));
      swing.step(1 / fps);
      expect(Number.isFinite(swing.speed)).toBe(true);
      expect(swing.ball.x).toBeGreaterThanOrEqual(swing.radius + 5);
      expect(swing.ball.x).toBeLessThanOrEqual(320 - swing.radius - 5);
      expect(swing.ball.y).toBeGreaterThanOrEqual(swing.radius + 5);
      expect(swing.ball.y).toBeLessThanOrEqual(568 - swing.radius - 5);
    }
  });

  it("survives a long background gap and resets safely after rotation", () => {
    const swing = new Swing(390, 844);
    swing.demonstrate(2, 2.25);
    swing.step(30);
    expect(Number.isFinite(swing.speed)).toBe(true);
    swing.resize(844, 390);
    expect(swing.speed).toBe(0);
    expect(Math.hypot(swing.ball.x - swing.anchor.x, swing.ball.y - swing.anchor.y)).toBeCloseTo(swing.length);
    expect(swing.step(0)).toBe(0);
  });

  it.each([[320, 568], [390, 844], [1440, 900]])("keeps the demonstration inside a %i by %i screen", (width, height) => {
    const swing = new Swing(width, height);
    for (let frame = 0; frame < 360; frame++) {
      swing.demonstrate(frame / 360 * Math.PI * 2, 2.25);
      expect(swing.ball.x - swing.radius).toBeGreaterThan(0);
      expect(swing.ball.x + swing.radius).toBeLessThan(width);
      expect(swing.ball.y - swing.radius).toBeGreaterThan(0);
      expect(swing.ball.y + swing.radius).toBeLessThan(height);
      expect(swing.speed).toBe(2.25);
    }
  });
});
