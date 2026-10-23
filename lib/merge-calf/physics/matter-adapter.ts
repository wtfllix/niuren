import Matter from "matter-js";
import { GameSession, type Piece } from "../core/session";
import { radiusFor, RULES } from "../core/rules";

export class CalfPhysics {
  readonly engine = Matter.Engine.create({ enableSleeping: false, positionIterations: 8, velocityIterations: 6 });
  readonly bodies = new Map<number, Matter.Body>();
  private candidates: [number, number][] = [];
  private disposed = false;
  private readonly contacts = (event: Matter.IEventCollision<Matter.Engine>) => {
    for (const pair of event.pairs) {
      const a = pair.bodyA.plugin.calfId as number | undefined;
      const b = pair.bodyB.plugin.calfId as number | undefined;
      if (a !== undefined && b !== undefined) this.candidates.push([a, b]);
    }
  };
  constructor(readonly session: GameSession) {
    const { width, height, wall } = RULES;
    Matter.Composite.add(this.engine.world, [
      Matter.Bodies.rectangle(wall / 2, height / 2, wall, height * 3, { isStatic: true }),
      Matter.Bodies.rectangle(width - wall / 2, height / 2, wall, height * 3, { isStatic: true }),
      Matter.Bodies.rectangle(width / 2, height + 20, width, 40, { isStatic: true }),
    ]);
    Matter.Events.on(this.engine, "collisionStart", this.contacts);
    Matter.Events.on(this.engine, "collisionActive", this.contacts);
  }
  add(piece: Piece, x: number, y: number) {
    const body = Matter.Bodies.circle(x, y, radiusFor(piece.level), {
      restitution: 0.12, friction: 0.3, frictionStatic: 0.5, frictionAir: 0.006,
      density: 0.001, slop: 0.02, plugin: { calfId: piece.id },
    }, 48);
    this.bodies.set(piece.id, body);
    Matter.Composite.add(this.engine.world, body);
    return body;
  }
  step() {
    if (this.disposed || this.session.snapshot().status !== "running") return;
    const drop = this.session.advance();
    if (drop) this.add(drop.piece, drop.input.xQ / RULES.positionScale, RULES.spawnY);
    this.candidates = [];
    Matter.Engine.update(this.engine, RULES.stepMs);
    // Never mutate the world inside a collision callback.
    for (const [a, b] of this.session.mergePairs(this.candidates)) {
      const left = this.bodies.get(a)!, right = this.bodies.get(b)!;
      const next = this.session.merge(a, b);
      if (!next) continue;
      const r = radiusFor(next.level);
      const x = Math.max(RULES.wall + r, Math.min(RULES.width - RULES.wall - r, (left.position.x + right.position.x) / 2));
      const y = Math.min(RULES.height - r, (left.position.y + right.position.y) / 2);
      Matter.Composite.remove(this.engine.world, [left, right]);
      this.bodies.delete(a); this.bodies.delete(b);
      const body = this.add(next, x, y);
      Matter.Body.setVelocity(body, { x: (left.velocity.x + right.velocity.x) / 2, y: (left.velocity.y + right.velocity.y) / 2 });
    }
    this.session.checkOverflow(new Map([...this.bodies].map(([id, body]) => [id, body.position.y - radiusFor(this.session.pieces.get(id)!.level)])));
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    Matter.Events.off(this.engine, "collisionStart", this.contacts);
    Matter.Events.off(this.engine, "collisionActive", this.contacts);
    Matter.Composite.clear(this.engine.world, false);
    Matter.Engine.clear(this.engine);
    this.bodies.clear(); this.session.pieces.clear(); this.candidates = [];
  }
}
