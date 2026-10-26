import { describe, expect, it, vi } from "vitest";
import Matter from "matter-js";
import { GameSession } from "@/lib/merge-calf/core/session";
import { BOMB_RULES, clearRadius, clearRecoveryFor, RULES, radiusFor } from "@/lib/merge-calf/core/rules";
import { CalfPhysics } from "@/lib/merge-calf/physics/matter-adapter";
import { Effects } from "@/lib/merge-calf/browser/effects";

function running(seed = "bomb") { const game = new GameSession(seed); game.play(); return game; }
function launch(game: GameSession) {
  while (!game.queueDrop(240)) game.advance();
  const drop = game.advance()!;
  expect(drop.kind).toBe("bomb");
  return drop;
}
function armLaunch(game: GameSession) { expect(game.toggleBomb()).toBe(true); return launch(game); }
function endGame(game: GameSession) {
  const p = game.spawn(1, -RULES.birthGraceFrames);
  p.overFrames = RULES.overflowFrames - 1;
  game.checkOverflow(new Map([[p.id, 0]]));
  expect(game.snapshot().status).toBe("ended");
}
function setup() {
  const game = running(); const exploded = vi.fn(), merged = vi.fn();
  const physics = new CalfPhysics(game, { exploded, merged });
  return { game, physics, exploded, merged };
}
function throwBomb(game: GameSession, physics: CalfPhysics, x = 240) {
  expect(game.toggleBomb()).toBe(true);
  expect(game.queueDrop(x)).toBe(true);
  physics.step();
  expect(physics.bombBody).not.toBeNull();
  return physics.bombBody!;
}

describe("bomb opportunities and queue", () => {
  it("starts free, switches/cancels without spending, spends only once on launch", () => {
    const g = running();
    expect(g.snapshot().clear).toMatchObject({ available: 1, uses: 0, purchases: 0, nextPrice: 50 });
    const before = g.snapshot();
    expect(g.toggleBomb()).toBe(true); expect(g.toggleBomb()).toBe(true);
    expect(g.snapshot()).toEqual(before);
    expect(g.toggleBomb()).toBe(true);
    expect(g.queueDrop(240)).toBe(true);
    expect(g.snapshot().clear).toMatchObject({ armed: true, available: 1, uses: 0 });
    expect(g.queueDrop(300)).toBe(false);
    expect(g.toggleBomb()).toBe(false); // pending release cannot change type
    g.advance();
    expect(g.snapshot().clear).toMatchObject({ armed: false, inFlight: true, available: 0, uses: 1 });
    expect(g.toggleBomb()).toBe(false); expect(g.buyClear()).toBe(false);
    expect(g.pieces.size).toBe(0); expect(g.snapshot().highest).toBe(before.highest);
    expect(g.explodeBomb([])).toEqual({ points: 0, pieces: [] });
    expect(g.explodeBomb([])).toBeNull();
    expect(g.snapshot().clear.uses).toBe(1);
  });

  it("preserves current/next, calf ids and 100 subsequent random levels", () => {
    const a = running("same"), b = running("same");
    const before = a.snapshot(); armLaunch(a);
    expect(a.snapshot().current).toBe(before.current); expect(a.snapshot().next).toBe(before.next);
    a.explodeBomb([]);
    for (let i = 0; i < 100; i++) {
      for (const game of [a, b]) {
        for (let f = 0; f < RULES.cooldownFrames; f++) game.advance();
        expect(game.queueDrop(240)).toBe(true);
      }
      const left = a.advance()!, right = b.advance()!;
      if (left.kind !== "calf" || right.kind !== "calf") throw new Error("Wrong entity type");
      expect(left.piece.id).toBe(right.piece.id); expect(left.piece.level).toBe(right.piece.level);
      expect([a.snapshot().current, a.snapshot().next]).toEqual([b.snapshot().current, b.snapshot().next]);
    }
    expect(a.inputs.filter(i => i.kind === "bomb")).toHaveLength(1);
  });

  it("allows normal calves while a bomb flies, but never a second bomb", () => {
    const g = running(); armLaunch(g);
    for (let i = 0; i < RULES.cooldownFrames; i++) g.advance();
    expect(g.toggleBomb()).toBe(false);
    expect(g.queueDrop(300)).toBe(true);
    expect(g.advance()?.kind).toBe("calf");
    expect(g.snapshot().clear.inFlight).toBe(true);
  });

  it("buys at exactly 50, blocks insufficient funds, held/armed/flying and paused states", () => {
    const g = running(); armLaunch(g);
    const ids = [11, 11, 11, 11, 5].map(level => g.spawn(level).id);
    g.explodeBomb(ids);
    expect(g.snapshot().score).toBe(49); expect(g.buyClear()).toBe(false);
    const a = g.spawn(1), b = g.spawn(1); g.merge(a.id, b.id);
    expect(g.snapshot().score).toBe(50); expect(g.buyClear()).toBe(true);
    expect(g.snapshot().score).toBe(0); expect(g.buyClear()).toBe(false);
    expect(g.toggleBomb()).toBe(true); expect(g.buyClear()).toBe(false);
    expect(g.toggleBomb()).toBe(true);
    expect(g.snapshot().clear).toMatchObject({ available: 1, purchases: 1, uses: 1 });
    expect(g.snapshot().score).toBe(0); // cancellation never refunds the price
    g.pause(); expect(g.buyClear()).toBe(false); expect(g.toggleBomb()).toBe(false);
  });

  it("charges 50/100/150, caps purchases at three and launches at four", () => {
    const g = running(); armLaunch(g);
    g.explodeBomb(Array.from({ length: 40 }, () => g.spawn(11).id));
    expect(g.snapshot().score).toBe(440);
    for (const price of [50, 100, 150]) {
      const before = g.snapshot().score;
      expect(g.buyClear()).toBe(true); expect(g.snapshot().score).toBe(before - price);
      expect(g.buyClear()).toBe(false);
      expect(g.toggleBomb()).toBe(true); expect(g.buyClear()).toBe(false);
      launch(g);
      expect(g.buyClear()).toBe(false); // no buy while airborne even with enough score
      g.explodeBomb([]);
    }
    expect(g.snapshot().clear).toMatchObject({ available: 0, purchases: 3, uses: 4, maxed: true, nextPrice: null });
    expect(g.buyClear()).toBe(false); expect(g.toggleBomb()).toBe(false);
  });

  it("ignores duplicate, dead and unknown ids, preserves highest and pays only once", () => {
    const g = running(); armLaunch(g);
    const a = g.spawn(11), b = g.spawn(3);
    const result = g.explodeBomb([a.id, a.id, b.id, 999]);
    expect(result?.points).toBe(14); expect(result?.pieces).toHaveLength(2);
    expect(g.snapshot().highest).toBe(11); expect(g.pieces.size).toBe(0);
    expect(g.explodeBomb([a.id])).toBeNull(); expect(g.snapshot().score).toBe(14);
  });

  it("pause cancels pending launch for free; end prevents all delayed scoring", () => {
    const g = running(); g.toggleBomb(); g.queueDrop(240); g.pause();
    expect(g.snapshot().clear).toMatchObject({ available: 1, uses: 0, armed: false, inFlight: false });
    g.play(); expect(g.advance()).toBeNull(); armLaunch(g);
    const ids = [g.spawn(11).id]; endGame(g);
    const score = g.snapshot().score;
    expect(g.bomb).toBeNull(); expect(g.buyClear()).toBe(false); expect(g.toggleBomb()).toBe(false);
    expect(g.queueDrop(240)).toBe(false); expect(g.explodeBomb(ids)).toBeNull();
    expect(g.snapshot().score).toBe(score);
  });
});

describe("bomb physics boundaries", () => {
  it("uses its own body/material, gravity and calf-free entity collection", () => {
    const { game, physics } = setup(); const bomb = throwBomb(game, physics);
    expect(bomb.circleRadius).toBe(BOMB_RULES.radius); expect(bomb.mass).toBe(BOMB_RULES.mass);
    expect(bomb.plugin.kind).toBe("bomb"); expect(bomb.plugin.calfId).toBeUndefined();
    expect(physics.bodies.size).toBe(0); expect(game.pieces.size).toBe(0);
    const y = bomb.position.y; physics.step(); expect(bomb.position.y).toBeGreaterThan(y);
    physics.dispose(); expect(physics.bombBody).toBeNull(); expect(game.bomb).toBeNull();
    expect(Matter.Composite.allBodies(physics.engine.world)).toHaveLength(0);
  });

  it("explodes on the floor even empty, once only and without refund", () => {
    const { game, physics, exploded } = setup(); throwBomb(game, physics);
    for (let i = 0; i < 180; i++) physics.step();
    expect(exploded).toHaveBeenCalledTimes(1);
    expect(exploded.mock.calls[0][0]).toMatchObject({ points: 0, ids: [] });
    expect(physics.bombBody).toBeNull(); expect(game.snapshot().clear).toMatchObject({ uses: 1, available: 0 });
    expect(game.snapshot().score).toBe(0); physics.dispose();
  });

  it("does not detonate on a side wall", () => {
    const { game, physics, exploded } = setup(); const bomb = throwBomb(game, physics);
    Matter.Body.setPosition(bomb, { x: RULES.wall + BOMB_RULES.radius - 2, y: 300 });
    Matter.Body.setVelocity(bomb, { x: -3, y: 0 }); physics.step();
    expect(exploded).not.toHaveBeenCalled(); expect(physics.bombBody).toBe(bomb);
    expect(game.snapshot().clear.inFlight).toBe(true); physics.dispose();
  });

  it("explodes at its contact centre on a live calf, deletes highest and edge intersections", () => {
    const { game, physics, exploded } = setup(); physics.engine.gravity.y = 0;
    const bomb = throwBomb(game, physics);
    Matter.Body.setPosition(bomb, { x: 240, y: 400 });
    const hit = game.spawn(1), high = game.spawn(11), edge = game.spawn(2), outside = game.spawn(3);
    physics.add(hit, 240, 429);
    physics.add(high, 400, 400);
    physics.add(edge, 240 - clearRadius - radiusFor(2) + 1, 400);
    physics.add(outside, 240 - clearRadius - radiusFor(3) - 3, 300);
    physics.step();
    expect(exploded).toHaveBeenCalledTimes(1);
    const event = exploded.mock.calls[0][0];
    expect(event.x).toBeCloseTo(bomb.position.x); expect(event.y).toBeCloseTo(bomb.position.y);
    expect(event.ids).toContain(hit.id); expect(event.ids).toContain(high.id); expect(event.ids).toContain(edge.id);
    expect(game.snapshot().score).toBe(14); expect(physics.bodies.has(outside.id)).toBe(true);
    expect(game.snapshot().highest).toBe(11); physics.dispose();
  });

  it("uses exact real-radius inclusive geometry for all levels", () => {
    const { game, physics } = setup();
    for (let level = 1; level <= 11; level++) {
      const p = game.spawn(level), distance = clearRadius + radiusFor(level);
      const body = physics.add(p, 240 + distance, 400);
      expect(physics.selectInRadius(240, 400, clearRadius)).toContain(p.id);
      Matter.Body.setPosition(body, { x: 240 + distance + .001, y: 400 });
      expect(physics.selectInRadius(240, 400, clearRadius)).not.toContain(p.id);
    }
    expect(clearRadius).toBeCloseTo((480 - 16) * .18); expect(clearRecoveryFor(11)).toBe(11);
    physics.dispose();
  });

  it("resolves explosion before same-frame merges, removes ghosts, then permits surviving merges", () => {
    const { game, physics, exploded, merged } = setup(); physics.engine.gravity.y = 0;
    const bomb = throwBomb(game, physics); Matter.Body.setPosition(bomb, { x: 200, y: 500 });
    const a = game.spawn(1), b = game.spawn(1), c = game.spawn(2), d = game.spawn(2);
    physics.add(a, 200, 529); physics.add(b, 225, 529);
    physics.add(c, 380, 550); physics.add(d, 412, 550);
    physics.step();
    expect(exploded).toHaveBeenCalledTimes(1); expect(merged).toHaveBeenCalledTimes(1);
    expect(merged.mock.calls[0][0].sources.sort()).toEqual([c.id, d.id]);
    expect(game.snapshot().score).toBe(2 + 3); // two level-1 clears + one level-3 merge
    expect([...game.pieces.values()].map(p => p.level)).toEqual([3]);
    expect(physics.bodies.size).toBe(1); expect(Matter.Composite.allBodies(physics.engine.world)).toHaveLength(4);
    for (let i = 0; i < 5; i++) physics.step();
    expect(exploded).toHaveBeenCalledTimes(1); expect(game.snapshot().score).toBe(5); physics.dispose();
  });

  it("does not add an explosion impulse to surviving bodies", () => {
    const left = setup(), right = setup();
    const bomb = throwBomb(left.game, left.physics);
    Matter.Body.setPosition(bomb, { x: 40, y: RULES.height - BOMB_RULES.radius + 1 });
    const bodies = [left, right].map(({ game, physics }) => {
      const body = physics.add(game.spawn(4), 400, 300);
      Matter.Body.setVelocity(body, { x: .5, y: 2 }); return body;
    });
    left.physics.step(); right.physics.step();
    expect(left.exploded).toHaveBeenCalledTimes(1); expect(bodies[0].velocity).toEqual(bodies[1].velocity);
    left.physics.dispose(); right.physics.dispose();
  });

  it("deduplicates floor plus multi-calf callbacks at the same step", () => {
    const { game, physics, exploded } = setup(); physics.engine.gravity.y = 0;
    const bomb = throwBomb(game, physics);
    Matter.Body.setPosition(bomb, { x: 240, y: RULES.height - BOMB_RULES.radius + 1 });
    physics.add(game.spawn(1), 215, 700); physics.add(game.spawn(2), 265, 700);
    physics.step(); physics.step();
    expect(exploded).toHaveBeenCalledTimes(1); expect(game.snapshot().score).toBe(3);
    expect(game.snapshot().clear.uses).toBe(1); physics.dispose();
  });

  it("times out a stuck bomb in simulation frames, freezes on pause, clears on end/dispose", () => {
    const { game, physics, exploded } = setup(); physics.engine.gravity.y = 0;
    throwBomb(game, physics);
    for (let i = 0; i < 100; i++) physics.step();
    const frame = game.frame; game.pause();
    for (let i = 0; i < BOMB_RULES.fuseFrames * 2; i++) physics.step();
    expect(game.frame).toBe(frame); expect(exploded).not.toHaveBeenCalled();
    game.play();
    while (game.frame < 1 + BOMB_RULES.fuseFrames - 1) physics.step();
    expect(exploded).not.toHaveBeenCalled(); physics.step();
    expect(exploded).toHaveBeenCalledTimes(1); physics.dispose();
    const other = setup(); other.physics.engine.gravity.y = 0; throwBomb(other.game, other.physics);
    endGame(other.game); const score = other.game.snapshot().score;
    other.physics.step(); expect(other.physics.bombBody).toBeNull();
    expect(other.exploded).not.toHaveBeenCalled(); expect(other.game.snapshot().score).toBe(score); other.physics.dispose();
  });

  it("visual clear feedback never increments combo state", () => {
    const effects = new Effects({ seed: "boom" }); effects.update(1);
    effects.merged({
      id: 1, sources: [2, 3], level: 5, x: 200, y: 300, points: 10, newHighest: false, frame: 1,
      combo: { count: 1, lastMergeAt: 0, chainId: 1 },
    });
    const combo = structuredClone(effects.combo);
    effects.clearBurst({ x: 200, y: 300, points: 12, count: 3 });
    expect(effects.combo).toEqual(combo); expect(effects.floats.at(-1)?.text).toBe("回收 +12");
    expect(effects.particles.length).toBeGreaterThan(0);
  });
});
