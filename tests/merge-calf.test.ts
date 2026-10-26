import { describe, expect, it } from "vitest";
import Matter from "matter-js";
import { GameSession } from "@/lib/merge-calf/core/session";
import { levelGenerator, quantizeX, RULES } from "@/lib/merge-calf/core/rules";
import { CalfPhysics } from "@/lib/merge-calf/physics/matter-adapter";
import { logicalX } from "@/lib/merge-calf/browser/input";
import { FixedLoop } from "@/lib/merge-calf/browser/loop";

describe("merge calf rules", () => {
  it("keeps seeded generation independent between sessions", () => {
    const a = levelGenerator("a"), b = levelGenerator("a"), other = levelGenerator("b");
    const expected = Array.from({ length: 100 }, () => a());
    Array.from({ length: 500 }, other);
    expect(Array.from({ length: 100 }, () => b())).toEqual(expected);
    expect(new Set(expected)).toEqual(new Set([1, 2, 3, 4, 5]));
  });
  it("records only accepted, quantized drops on simulation frames", () => {
    const game = new GameSession("drop");
    expect(game.queueDrop(0)).toBe(false);
    game.play();
    expect(game.queueDrop(NaN)).toBe(false);
    expect(game.queueDrop(-100)).toBe(true);
    expect(game.queueDrop(200)).toBe(false);
    const drop = game.advance()!;
    if (drop.kind !== "calf") throw new Error("Expected calf");
    expect(drop.input).toEqual({ frame: 1, xQ: quantizeX(-100, drop.piece.level) });
    expect(game.queueDrop(200)).toBe(false);
    for (let i = 0; i < RULES.cooldownFrames - 2; i++) game.advance();
    expect(game.queueDrop(200)).toBe(false);
    game.advance();
    expect(game.queueDrop(200)).toBe(true);
    game.pause(); game.play(); game.advance();
    expect(game.inputs).toHaveLength(1); // pending input was cancelled by pause
  });
  it("deduplicates three-body contacts with stable ordering and scores once", () => {
    const game = new GameSession("merge");
    const pieces = [game.spawn(1), game.spawn(1), game.spawn(1)];
    const pairs = game.mergePairs([[3, 2], [2, 1], [1, 2], [3, 1]]);
    expect(pairs).toEqual([[1, 2]]);
    expect(game.merge(...pairs[0])?.level).toBe(2);
    expect(game.merge(1, 2)).toBeNull();
    expect(game.snapshot().score).toBe(1);
    expect(game.pieces.has(pieces[2].id)).toBe(true);
  });
  it("permits a chain on subsequent steps and leaves level 11 unmerged", () => {
    const game = new GameSession("chain");
    const a = game.spawn(1), b = game.spawn(1), c = game.spawn(2);
    const next = game.merge(a.id, b.id)!;
    expect(game.mergePairs([[next.id, c.id]])).toEqual([[c.id, next.id]]);
    expect(game.merge(next.id, c.id)?.level).toBe(3);
    expect(game.snapshot().score).toBe(4);
    const x = game.spawn(11), y = game.spawn(11);
    expect(game.mergePairs([[x.id, y.id]])).toEqual([]);
    expect(game.merge(x.id, y.id)).toBeNull();
    expect(game.pieces.has(x.id)).toBe(true);
  });
  it("honors birth exemption, continuous overflow, and paused simulation", () => {
    const game = new GameSession("overflow"); game.play();
    const piece = game.spawn(1);
    const tops = new Map([[piece.id, 40]]);
    for (let i = 0; i < RULES.birthGraceFrames - 1; i++) { game.advance(); game.checkOverflow(tops); }
    expect(piece.overFrames).toBe(0);
    game.advance(); game.checkOverflow(tops);
    expect(piece.overFrames).toBe(1);
    game.pause();
    for (let i = 0; i < 500; i++) { game.advance(); game.checkOverflow(tops); }
    expect(piece.overFrames).toBe(1);
    game.play();
    for (let i = 0; i < RULES.overflowFrames - 2; i++) { game.advance(); game.checkOverflow(tops); }
    expect(game.snapshot().status).toBe("running");
    game.advance(); game.checkOverflow(tops);
    expect(game.snapshot().status).toBe("ended");
  });
  it("settles once from pause, discards an unfinished bomb and freezes the run", () => {
    const game = new GameSession("manual-finish");
    expect(game.finish()).toBe(false);
    game.play();
    game.toggleBomb();
    expect(game.queueDrop(240)).toBe(true);
    expect(game.advance()?.kind).toBe("bomb");
    expect(game.snapshot().clear.inFlight).toBe(true);
    game.pause();
    expect(game.finish()).toBe(true);
    expect(game.snapshot()).toMatchObject({ status: "ended", warning: false, clear: { inFlight: false, armed: false } });
    expect(game.summary()).toMatchObject({ clearUses: 1, clearGain: 0, score: 0 });
    const frame = game.frame;
    expect(game.finish()).toBe(false);
    expect(game.advance()).toBeNull();
    expect(game.frame).toBe(frame);
  });
  it("does not let new drops reset another piece's failure timer", () => {
    const game = new GameSession("spam"); game.play();
    const piece = game.spawn(1, -RULES.birthGraceFrames);
    for (let i = 0; i < RULES.overflowFrames; i++) {
      game.queueDrop(240); game.advance(); game.checkOverflow(new Map([[piece.id, 20]]));
    }
    expect(game.inputs.length).toBeGreaterThan(1);
    expect(game.snapshot().status).toBe("ended");
  });
  it("checks the post-merge top, resetting danger only once below the line", () => {
    const game = new GameSession("safe"); game.play();
    const a = game.spawn(1), b = game.spawn(1);
    a.overFrames = RULES.overflowFrames - 1;
    const merged = game.merge(a.id, b.id)!;
    game.checkOverflow(new Map([[merged.id, RULES.failY + 1]]));
    expect(merged.overFrames).toBe(0);
    expect(game.snapshot().status).toBe("running");
  });
});

describe("Matter adapter", () => {
  it("merges real simultaneous contacts once, and disposes the world", () => {
    const game = new GameSession("physics"); const physics = new CalfPhysics(game);
    game.play();
    for (const x of [200, 225, 250]) physics.add(game.spawn(1), x, 500);
    physics.step();
    expect(game.snapshot().score).toBe(1);
    expect(physics.bodies.size).toBe(2);
    expect([...game.pieces.values()].map((p) => p.level).sort()).toEqual([1, 2]);
    physics.dispose(); physics.dispose(); physics.step();
    expect(Matter.Composite.allBodies(physics.engine.world)).toHaveLength(0);
    expect(physics.bodies.size).toBe(0);
  });
  it("advances gravity and stacks on the floor, pausing without advancement", () => {
    const game = new GameSession("floor"); const physics = new CalfPhysics(game);
    game.play(); const body = physics.add(game.spawn(11), 240, 200);
    for (let i = 0; i < 240; i++) physics.step();
    expect(body.position.y).toBeCloseTo(RULES.height - RULES.radii[10], 0);
    game.pause(); const frame = game.frame;
    physics.step(); expect(game.frame).toBe(frame);
    expect(game.pieces.size).toBe(1);
    physics.dispose();
  });
});

describe("display and clock", () => {
  it("maps css coordinates consistently at different sizes and offsets", () => {
    for (const width of [240, 320, 420, 960]) {
      expect(logicalX(37 + width * .25, { left: 37, width })).toBe(120);
      expect(logicalX(37 + width * .75, { left: 37, width })).toBe(360);
    }
    expect(logicalX(-20, { left: 0, width: 240 })).toBe(0);
    expect(logicalX(600, { left: 0, width: 240 })).toBe(480);
  });
  function clock() {
    let id = 0, steps = 0;
    const jobs = new Map<number, (time: number) => void>();
    const loop = new FixedLoop({ request: (fn) => { jobs.set(++id, fn); return id; }, cancel: (key) => { jobs.delete(key); } }, () => steps++, () => {}, () => { throw new Error("loop failed"); });
    return { loop, jobs, steps: () => steps, tick: (time: number) => { const job = [...jobs.entries()][0]; jobs.delete(job[0]); job[1](time); } };
  }
  it("runs at the same speed at 30, 60 and 120 Hz", () => {
    for (const hz of [30, 60, 120]) {
      const c = clock(); c.loop.start(); c.tick(0);
      for (let i = 1; i <= hz * 2; i++) c.tick(i * 1000 / hz);
      expect(c.steps()).toBe(120); c.loop.stop();
    }
  });
  it("owns a single loop through repeated starts, pause, disposal and remount", () => {
    const c = clock(); c.loop.start(); c.loop.start();
    expect(c.jobs.size).toBe(1); c.tick(0); c.tick(20);
    c.loop.stop(); c.loop.stop(); expect(c.jobs.size).toBe(0);
    c.loop.start(); c.tick(100000); expect(c.steps()).toBe(1);
    c.tick(100020); expect(c.steps()).toBe(2);
    c.loop.stop(); expect(c.jobs.size).toBe(0);
    const second = clock(); second.loop.start(); expect(second.jobs.size).toBe(1);
    second.loop.stop();
  });
});
