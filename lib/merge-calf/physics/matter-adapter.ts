import Matter from "matter-js";
import { GameSession, type Piece } from "../core/session";
import { BOMB_RULES, clearRadius, mergePoints, radiusFor, RULES } from "../core/rules";
import type { ComboState } from "../core/combo";

export type ImpactEvent = {
  a: number;
  b: number;
  nx: number;
  ny: number;
  speed: number;
  frame: number;
};

export type MergeEvent = {
  id: number;
  sources: [number, number];
  level: number;
  x: number;
  y: number;
  points: number;
  newHighest: boolean;
  frame: number;
  combo: ComboState;
};

export type VisualHooks = {
  impact?: (event: ImpactEvent) => void;
  merged?: (event: MergeEvent) => void;
  exploded?: (event: { x: number; y: number; points: number; ids: number[]; frame: number }) => void;
};

export class CalfPhysics {
  readonly engine = Matter.Engine.create({ enableSleeping: false, positionIterations: 8, velocityIterations: 6 });
  readonly bodies = new Map<number, Matter.Body>();
  bombBody: Matter.Body | null = null;
  private bombContact = false;
  private candidates: [number, number][] = [];
  private disposed = false;
  private readonly contacts = (event: Matter.IEventCollision<Matter.Engine>) => {
    const running = this.session.snapshot().status === "running";
    for (const pair of event.pairs) {
      // Side walls only deflect bombs. A live calf or the explicitly tagged floor detonates.
      if (this.bombBody && (pair.bodyA === this.bombBody || pair.bodyB === this.bombBody)) {
        const other = pair.bodyA === this.bombBody ? pair.bodyB : pair.bodyA;
        if (running && (other.plugin.surface === "floor" || this.session.pieces.has(other.plugin.calfId))) this.bombContact = true;
        continue;
      }
      const a = pair.bodyA.plugin.calfId as number | undefined;
      const b = pair.bodyB.plugin.calfId as number | undefined;
      if (a === undefined && b === undefined) continue;
      // Only real calf pairs are merge candidates; walls and floor never merge.
      if (a !== undefined && b !== undefined) this.candidates.push([a, b]);
      if (!running || !this.hooks.impact) continue;
      const normal = pair.collision.normal;
      const relative = {
        x: pair.bodyB.velocity.x - pair.bodyA.velocity.x,
        y: pair.bodyB.velocity.y - pair.bodyA.velocity.y,
      };
      this.hooks.impact({
        a: a ?? -1,
        b: b ?? -1,
        nx: normal.x,
        ny: normal.y,
        speed: Math.abs(relative.x * normal.x + relative.y * normal.y),
        frame: this.session.frame,
      });
    }
  };
  constructor(readonly session: GameSession, private readonly hooks: VisualHooks = {}) {
    const { width, height, wall } = RULES;
    Matter.Composite.add(this.engine.world, [
      Matter.Bodies.rectangle(wall / 2, height / 2, wall, height * 3, { isStatic: true }),
      Matter.Bodies.rectangle(width - wall / 2, height / 2, wall, height * 3, { isStatic: true }),
      Matter.Bodies.rectangle(width / 2, height + 20, width, 40, { isStatic: true, plugin: { surface: "floor" } }),
    ]);
    Matter.Events.on(this.engine, "collisionStart", this.contacts);
    Matter.Events.on(this.engine, "collisionActive", this.contacts);
  }
  add(piece: Piece, x: number, y: number) {
    const body = Matter.Bodies.circle(x, y, radiusFor(piece.level, this.session.profile), {
      restitution: 0.12, friction: 0.3, frictionStatic: 0.5, frictionAir: 0.006,
      density: 0.001, slop: 0.02, plugin: { calfId: piece.id },
    }, 48);
    this.bodies.set(piece.id, body);
    Matter.Composite.add(this.engine.world, body);
    return body;
  }
  /** Circle test against real Matter centres/radii; preview pieces are not bodies. */
  selectInRadius(x: number, y: number, radius: number): number[] {
    const ids: number[] = [];
    for (const [id, body] of this.bodies) {
      const piece = this.session.pieces.get(id);
      if (!piece) continue;
      const r = radiusFor(piece.level, this.session.profile);
      const dx = body.position.x - x;
      const dy = body.position.y - y;
      const limitSquared = (radius + r) ** 2;
      // Preserve inclusive edge contact when decimal radii incur floating-point roundoff.
      if (dx * dx + dy * dy <= limitSquared + Number.EPSILON * Math.max(1, limitSquared) * 8) ids.push(id);
    }
    return ids.sort((a, b) => a - b);
  }

  /** Removes bodies outside Engine.update, including the post-update explosion boundary. */
  removePieces(ids: readonly number[]) {
    const set = new Set(ids);
    const removed: Matter.Body[] = [];
    for (const id of set) {
      const body = this.bodies.get(id);
      if (!body) continue;
      removed.push(body);
      this.bodies.delete(id);
    }
    if (removed.length) Matter.Composite.remove(this.engine.world, removed);
    this.candidates = this.candidates.filter(([a, b]) => !set.has(a) && !set.has(b));
  }

  private addBomb(x: number) {
    const { radius, mass, restitution, friction, frictionStatic, frictionAir, slop } = BOMB_RULES;
    const body = Matter.Bodies.circle(x, RULES.spawnY, radius, { restitution, friction, frictionStatic, frictionAir, slop, plugin: { kind: "bomb" } }, 48);
    Matter.Body.setMass(body, mass);
    this.bombBody = body;
    this.bombContact = false;
    Matter.Composite.add(this.engine.world, body);
  }

  private removeBomb() {
    if (this.bombBody) Matter.Composite.remove(this.engine.world, this.bombBody);
    this.bombBody = null;
    this.bombContact = false;
  }

  private explode() {
    if (!this.bombBody) return;
    const { x, y } = this.bombBody.position;
    const result = this.session.explodeBomb(this.selectInRadius(x, y, clearRadius));
    this.removeBomb();
    if (!result) return;
    const ids = result.pieces.map((piece) => piece.id);
    this.removePieces(ids);
    this.hooks.exploded?.({ x, y, ids, points: result.points, frame: this.session.frame });
  }

  step() {
    if (this.disposed) return;
    if (this.session.snapshot().status === "ended") { this.removeBomb(); return; }
    if (this.session.snapshot().status !== "running") return;
    const drop = this.session.advance();
    if (drop?.kind === "calf") this.add(drop.piece, drop.input.xQ / RULES.positionScale, RULES.spawnY);
    if (drop?.kind === "bomb") this.addBomb(drop.input.xQ / RULES.positionScale);
    this.candidates = [];
    Matter.Engine.update(this.engine, RULES.stepMs);
    // Deterministic order: explosion first, surviving calf merges second, overflow last.
    // removePieces also prunes candidate pairs, so cleared calves never earn merge points.
    if (this.bombBody && (this.bombContact || (this.session.bomb && this.session.frame - this.session.bomb.bornFrame >= BOMB_RULES.fuseFrames))) this.explode();
    // Never mutate the world inside a collision callback.
    for (const [a, b] of this.session.mergePairs(this.candidates)) {
      const left = this.bodies.get(a)!, right = this.bodies.get(b)!;
      const beforeHighest = this.session.snapshot().highest;
      const next = this.session.merge(a, b);
      if (!next) continue;
      const r = radiusFor(next.level, this.session.profile);
      const x = Math.max(RULES.wall + r, Math.min(RULES.width - RULES.wall - r, (left.position.x + right.position.x) / 2));
      const y = Math.min(RULES.height - r, (left.position.y + right.position.y) / 2);
      Matter.Composite.remove(this.engine.world, [left, right]);
      this.bodies.delete(a); this.bodies.delete(b);
      const body = this.add(next, x, y);
      Matter.Body.setVelocity(body, { x: (left.velocity.x + right.velocity.x) / 2, y: (left.velocity.y + right.velocity.y) / 2 });
      this.hooks.merged?.({
        id: next.id, sources: [a, b], level: next.level, x, y,
        points: mergePoints(next.level), newHighest: next.level > beforeHighest, frame: this.session.frame,
        combo: this.session.comboState()!,
      });
    }
    this.session.checkOverflow(new Map([...this.bodies].map(([id, body]) => [id, body.position.y - radiusFor(this.session.pieces.get(id)!.level, this.session.profile)])));
    if (this.session.snapshot().status === "ended") this.removeBomb();
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    Matter.Events.off(this.engine, "collisionStart", this.contacts);
    Matter.Events.off(this.engine, "collisionActive", this.contacts);
    Matter.Composite.clear(this.engine.world, false);
    Matter.Engine.clear(this.engine);
    this.bodies.clear(); this.session.pieces.clear(); this.candidates = [];
    this.bombBody = null; this.bombContact = false; this.session.discardBomb();
  }
}
