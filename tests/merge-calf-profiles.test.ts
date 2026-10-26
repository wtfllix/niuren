import { describe, expect, it } from "vitest";
import Matter from "matter-js";
import { DEFAULT_PROFILE, PROFILES, profileId } from "@/lib/merge-calf/core/profiles";
import { gameplayRandom, levelGenerator, quantizeX, radiusFor, RULES, clearRadius } from "@/lib/merge-calf/core/rules";
import { GameSession } from "@/lib/merge-calf/core/session";
import { CalfPhysics } from "@/lib/merge-calf/physics/matter-adapter";

it("defines four immutable, versioned groups with B default and legacy A preserved", () => {
  expect(DEFAULT_PROFILE).toBe(PROFILES.B); expect(profileId("invalid")).toBe("B");
  expect(PROFILES.A.radii).toEqual([14,19,25,32,40,49,59,70,82,95,110]);
  expect(PROFILES.C.radii).toEqual([19.2,28.8,38.4,48,57.6,67.2,76.8,86.4,96,105.6,115.2]);
  expect(PROFILES.A.radii).toBe(PROFILES.B.radii); expect(PROFILES.C.radii).toBe(PROFILES.D.radii);
  expect(PROFILES.A.spawnWeights).toEqual([35,30,20,10,5]); expect(PROFILES.D.spawnWeights).toEqual([20,20,20,20,20]);
  expect(PROFILES.A.version).toBe("merge-calf-prototype-1");
  expect(new Set(Object.values(PROFILES).map(p => p.version)).size).toBe(4);
  expect(Object.isFrozen(PROFILES.D.radii)).toBe(true);
});

it("uses the same underlying random samples in every group, unaffected by other sessions", () => {
  for (const profile of Object.values(PROFILES)) {
    const unit = gameplayRandom("pace-01"), generated = levelGenerator("pace-01", profile);
    const other = levelGenerator("effects-and-strategy-independent", PROFILES.B);
    for (let i = 0; i < 300; i++) {
      other(); other(); const roll = unit() * 100; let sum = 0;
      const index = profile.spawnWeights.findIndex(weight => { sum += weight; return roll < sum; });
      expect(generated()).toBe(index + 1);
    }
  }
});

describe.each(Object.values(PROFILES))("profile $id", profile => {
  it("uses the selected radii in real bodies, clamping and range-clear intersections", () => {
    const g = new GameSession("radii", undefined, profile), physics = new CalfPhysics(g);
    for (let level = 1; level <= 11; level++) {
      const r = radiusFor(level, profile), piece = g.spawn(level), body = physics.add(piece, 240, 400);
      expect(body.circleRadius).toBe(r);
      expect(quantizeX(-1000, level, profile) / 16).toBeGreaterThanOrEqual(8 + r);
      expect(quantizeX(1000, level, profile) / 16).toBeLessThanOrEqual(472 - r);
      Matter.Body.setPosition(body, { x: 240 + clearRadius + r, y: 400 });
      expect(physics.selectInRadius(240, 400, clearRadius)).toContain(piece.id);
      Matter.Body.setPosition(body, { x: 240 + clearRadius + r + .001, y: 400 });
      expect(physics.selectInRadius(240, 400, clearRadius)).not.toContain(piece.id);
    }
    expect(g.rulesVersion).toBe(profile.version); physics.dispose();
  });

  it("creates full-size merged bodies and keeps two top-level calves inside the walls", () => {
    const g = new GameSession("large", undefined, profile), physics = new CalfPhysics(g); g.play();
    const a = g.spawn(8), b = g.spawn(8); physics.add(a, 180, 500); physics.add(b, 180 + radiusFor(8, profile) * 1.8, 500);
    physics.step(); const merged = [...g.pieces.values()].find(p => p.level === 9)!;
    expect(merged).toBeDefined(); expect(physics.bodies.get(merged.id)!.circleRadius).toBe(profile.radii[8]);
    physics.dispose();
    const h = new GameSession("two-high", undefined, profile), world = new CalfPhysics(h); h.play(); const r = radiusFor(11, profile);
    for (const x of [8 + r, 472 - r]) world.add(h.spawn(11), x, 500);
    for (let i = 0; i < 240; i++) world.step();
    expect(h.snapshot().status).toBe("running"); expect(h.pieces.size).toBe(2);
    for (const body of world.bodies.values()) {
      expect(body.bounds.min.x).toBeGreaterThan(7.5); expect(body.bounds.max.x).toBeLessThan(472.5);
      expect(body.position.y).toBeCloseTo(720 - r, 0);
    }
    world.dispose();
  });

  it("checks the configured top and preserves the calf queue around a bomb", () => {
    const g = new GameSession("bomb-profile", undefined, profile), physics = new CalfPhysics(g); g.play();
    const before = g.snapshot(); g.toggleBomb(); g.queueDrop(240); physics.step();
    expect(g.snapshot().current).toBe(before.current); expect(g.snapshot().next).toBe(before.next);
    expect(g.snapshot().clear).toMatchObject({ uses: 1, available: 0 });
    const body = physics.bombBody!; Matter.Body.setPosition(body, { x: 240, y: 690 });
    const piece = g.spawn(11); physics.add(piece, 240, 720 - radiusFor(11, profile)); physics.step();
    expect(g.pieces.has(piece.id)).toBe(false); expect(g.snapshot().score).toBe(11);
    expect(g.snapshot().clear.inFlight).toBe(false); physics.dispose();
    const h = new GameSession("fail-profile", undefined, profile), world = new CalfPhysics(h); h.play();
    const p = h.spawn(11, -RULES.birthGraceFrames); p.overFrames = 119;
    const top = world.add(p, 240, 119 + radiusFor(11, profile)); Matter.Body.setStatic(top, true); world.step();
    expect(h.snapshot().status).toBe("ended"); world.dispose();
  });
});
