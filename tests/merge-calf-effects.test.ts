import { describe, expect, it } from "vitest";
import { EFFECT_RULES, Effects, type ImpactEvent, type MergeEvent } from "@/lib/merge-calf/browser/effects";
import { ComboCounter } from "@/lib/merge-calf/core/combo";
import { GameSession } from "@/lib/merge-calf/core/session";
import { CalfPhysics } from "@/lib/merge-calf/physics/matter-adapter";

function merge(overrides: Partial<MergeEvent> = {}): MergeEvent {
  return {
    id: 1, sources: [2, 3], level: 2, x: 240, y: 300, points: 1, newHighest: false, frame: 10,
    combo: { count: 1, lastMergeAt: 0, chainId: 1 }, ...overrides,
  };
}
function impact(overrides: Partial<ImpactEvent> = {}): ImpactEvent {
  return { a: 1, b: 2, nx: 0, ny: 1, speed: 16, frame: 10, ...overrides };
}

describe("impact squash", () => {
  it("ignores resting contacts and applies a decaying squash to both bodies", () => {
    const fx = new Effects({ seed: "impact" });
    fx.impact(impact({ speed: 0.4 }));
    expect(fx.squash(1, 10)).toBeNull();
    fx.impact(impact({ frame: 5 }));
    const first = fx.squash(1, 5)!;
    expect(first.amount).toBeGreaterThan(EFFECT_RULES.squashMin);
    expect(first.amount).toBeLessThanOrEqual(EFFECT_RULES.squashMax);
    expect(fx.squash(2, 5)).not.toBeNull();
    expect(fx.squash(1, 6)!.amount).toBeLessThan(first.amount);
    expect(fx.squash(1, 5 + EFFECT_RULES.squashFrames)).toBeNull();
  });

  it("enforces a per-body cooldown so a stack cannot keep jittering", () => {
    const fx = new Effects({ seed: "cooldown" });
    fx.impact(impact({ frame: 0, speed: 4 }));
    const weak = fx.squash(1, 0)!.amount;
    fx.impact(impact({ frame: 3, speed: 16 }));
    expect(fx.squash(1, 3)!.amount).toBeLessThan(weak);
    fx.impact(impact({ frame: EFFECT_RULES.impactCooldownFrames, speed: 16 }));
    expect(fx.squash(1, EFFECT_RULES.impactCooldownFrames)!.amount).toBeGreaterThan(weak);
  });

  it("squashes a calf against a wall with the static side marked as -1", () => {
    const fx = new Effects({ seed: "wall" });
    fx.impact(impact({ a: 4, b: -1, nx: 0, ny: 1, frame: 0 }));
    expect(fx.squash(4, 0)!.angle).toBeCloseTo(Math.PI / 2, 5);
    expect(fx.squash(3, 0)).toBeNull();
  });
});

describe("merge feedback", () => {
  it("pops new bodies from a readable size, overshoots once and settles", () => {
    const fx = new Effects({ seed: "spawn" });
    fx.merged(merge({ id: 9, level: 2, frame: 0 }));
    expect(fx.spawnScale(9, 0)).toBeCloseTo(EFFECT_RULES.spawnStartScale, 5);
    expect(fx.spawnScale(9, EFFECT_RULES.spawnFrames / 2)).toBeGreaterThan(1);
    expect(fx.spawnScale(9, EFFECT_RULES.spawnFrames)).toBe(1);
    expect(fx.spawns.has(9)).toBe(false);
    expect(fx.spawnScale(123, 0)).toBe(1);
  });

  it("drops effects for source entities and caps particles, rings and floats", () => {
    const fx = new Effects({ seed: "cap" });
    fx.merged(merge({ id: 5, sources: [6, 7], frame: 0 }));
    expect(fx.squashes.has(5)).toBe(false);
    expect(fx.spawns.has(6)).toBe(false);
    for (let i = 0; i < 200; i++) fx.merged(merge({ id: 100 + i, sources: [200 + i, 300 + i], level: 11, points: 55, frame: 0 }));
    expect(fx.particles.length).toBeLessThanOrEqual(EFFECT_RULES.maxParticles);
    expect(fx.rings.length).toBeLessThanOrEqual(EFFECT_RULES.maxRings);
    expect(fx.floats.length).toBeLessThanOrEqual(EFFECT_RULES.maxFloats);
    expect(fx.floats.at(-1)?.text).toBe("+55");
  });

  it("gives a first-time highest level a louder burst", () => {
    const normal = new Effects({ seed: "burst" });
    normal.merged(merge({ level: 3, frame: 0, newHighest: false }));
    const record = new Effects({ seed: "burst" });
    record.merged(merge({ level: 3, frame: 0, newHighest: true }));
    expect(record.particles.length).toBeGreaterThan(normal.particles.length);
    expect(record.rings.length).toBeGreaterThan(normal.rings.length);
    expect(record.floats[0].size).toBeGreaterThan(normal.floats[0].size);
  });

  it("renders the real-time combo snapshot produced by the session", () => {
    const fx = new Effects({ seed: "combo" });
    const counter = new ComboCounter();
    fx.update(0);
    fx.merged(merge({ frame: 0, combo: counter.merge(0) }));
    expect(fx.combo?.count).toBe(1);
    fx.merged(merge({ frame: 30, combo: counter.merge(500) }));
    expect(fx.combo?.count).toBe(2);
    fx.merged(merge({ frame: 60, combo: counter.merge(2_000) }));
    expect(fx.combo?.count).toBe(3);
    fx.merged(merge({ frame: 61, combo: counter.merge(3_501) }));
    expect(fx.combo?.count).toBe(1);
  });

  it("does not change scoring or physics when effects are enabled", () => {
    function run(effectsOn: boolean) {
      const session = new GameSession("deterministic");
      const fx = new Effects({ seed: "deterministic", enabled: effectsOn });
      const physics = new CalfPhysics(session, { impact: (event) => fx.impact(event), merged: (event) => fx.merged(event) });
      session.play();
      let maxParticles = 0;
      for (let i = 0; i < 900; i++) {
        if (i % 25 === 0) session.queueDrop(60 + (i * 53) % 360);
        physics.step();
        fx.update(session.frame);
        maxParticles = Math.max(maxParticles, fx.particles.length);
      }
      const result = {
        hud: session.snapshot(),
        inputs: session.inputs,
        pieces: [...session.pieces.values()].map((piece) => [piece.id, piece.level, piece.overFrames]),
        bodies: [...physics.bodies].map(([id, body]) => [id, Math.round(body.position.x * 1000), Math.round(body.position.y * 1000)]),
        particles: maxParticles,
      };
      physics.dispose();
      return result;
    }
    const withEffects = run(true);
    const withoutEffects = run(false);
    expect(withEffects.particles).toBeGreaterThan(0);
    expect(withoutEffects.particles).toBe(0);
    const play = ({ hud, inputs, pieces, bodies }: typeof withEffects) => ({ hud, inputs, pieces, bodies });
    expect(play(withEffects)).toEqual(play(withoutEffects));
  });
});

describe("adapter integration", () => {
  it("stops emitting strong impacts once a mixed pile has settled", () => {
    const session = new GameSession("settle");
    let strong = 0;
    const physics = new CalfPhysics(session, {
      impact: (event) => { if (event.speed >= EFFECT_RULES.impactMinSpeed) strong++; },
    });
    session.play();
    for (let i = 0; i < 6; i++) physics.add(session.spawn(i + 1), 90 + i * 58, 220 + i * 20);
    for (let i = 0; i < 600; i++) physics.step();
    const settled = strong;
    for (let i = 0; i < 600; i++) physics.step();
    expect(session.snapshot().status).toBe("running");
    expect(strong - settled).toBeLessThan(5);
    physics.dispose();
  });

  it("emits one merge burst for a three-body contact and forgets both sources", () => {
    const session = new GameSession("three-fx");
    const bursts: MergeEvent[] = [];
    const fx = new Effects({ seed: "three-fx" });
    const physics = new CalfPhysics(session, {
      impact: (event) => fx.impact(event),
      merged: (event) => { bursts.push(event); fx.merged(event); },
    });
    session.play();
    for (const x of [200, 225, 250]) physics.add(session.spawn(1), x, 500);
    physics.step();
    expect(bursts).toHaveLength(1);
    expect(session.snapshot().score).toBe(1);
    expect(fx.spawns.has(bursts[0].id)).toBe(true);
    expect(fx.squashes.has(bursts[0].sources[0])).toBe(false);
    expect(fx.squashes.has(bursts[0].sources[1])).toBe(false);
    expect(fx.particles.length).toBeGreaterThan(0);
    physics.dispose();
  });
});

describe("effects switches", () => {
  it("produces no visual state when disabled or when reduced motion is requested", () => {
    const off = new Effects({ seed: "off", enabled: false });
    off.merged(merge({ frame: 4 }));
    off.impact(impact({ frame: 4 }));
    expect(off.particles).toEqual([]);
    expect(off.spawnScale(1, 4)).toBe(1);
    expect(off.squash(1, 4)).toBeNull();
    off.setEnabled(true);
    off.merged(merge({ frame: 5 }));
    expect(off.particles.length).toBeGreaterThan(0);

    const reduced = new Effects({ seed: "reduced", reduced: true });
    reduced.setEnabled(true);
    reduced.merged(merge({ frame: 6 }));
    expect(reduced.enabled).toBe(false);
    expect(reduced.particles).toEqual([]);
  });

  it("clears every layer on restart and disposal", () => {
    const fx = new Effects({ seed: "clear" });
    fx.merged(merge({ frame: 0 }));
    fx.impact(impact({ frame: 0 }));
    expect(fx.particles.length).toBeGreaterThan(0);
    fx.clear();
    expect(fx.particles).toEqual([]);
    expect(fx.rings).toEqual([]);
    expect(fx.floats).toEqual([]);
    expect(fx.squashes.size).toBe(0);
    expect(fx.spawns.size).toBe(0);
    expect(fx.combo).toBeNull();
  });
});
