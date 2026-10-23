import { levelGenerator, mergePoints, quantizeX, RULES } from "./rules";

export type GameStatus = "ready" | "running" | "paused" | "ended";
export type DropInput = { frame: number; xQ: number };
export type Piece = { id: number; level: number; bornFrame: number; overFrames: number };
export type Hud = { status: GameStatus; score: number; current: number; next: number; highest: number; warning: boolean };

/** Rules and input log only. No React, DOM, physics-engine globals or network. */
export class GameSession {
  readonly pieces = new Map<number, Piece>();
  readonly inputs: DropInput[] = [];
  readonly rulesVersion = RULES.version;
  frame = 0;
  private nextId = 1;
  private lastDrop = -RULES.cooldownFrames;
  private pendingX: number | null = null;
  private readonly generate: () => number;
  private hud: Hud;
  constructor(readonly seed: string, private readonly notify: (hud: Hud) => void = () => {}) {
    this.generate = levelGenerator(seed);
    this.hud = { status: "ready", score: 0, current: this.generate(), next: this.generate(), highest: 1, warning: false };
  }
  snapshot(): Hud { return { ...this.hud }; }
  private publish() { this.notify(this.snapshot()); }
  play() {
    if (this.hud.status === "ready" || this.hud.status === "paused") {
      this.hud.status = "running";
      this.publish();
    }
  }
  pause() {
    this.pendingX = null;
    if (this.hud.status !== "running") return;
    this.hud.status = "paused";
    this.publish();
  }
  queueDrop(x: number) {
    if (!Number.isFinite(x) || this.hud.status !== "running" || this.pendingX !== null || this.frame + 1 - this.lastDrop < RULES.cooldownFrames) return false;
    this.pendingX = quantizeX(x, this.hud.current);
    return true;
  }
  advance(): { piece: Piece; input: DropInput } | null {
    if (this.hud.status !== "running") return null;
    this.frame++;
    if (this.pendingX === null) return null;
    const input = { frame: this.frame, xQ: this.pendingX };
    this.inputs.push(input);
    this.pendingX = null;
    this.lastDrop = this.frame;
    const piece = this.spawn(this.hud.current);
    this.hud.current = this.hud.next;
    this.hud.next = this.generate();
    this.publish();
    return { piece, input };
  }
  spawn(level: number, bornFrame = this.frame): Piece {
    if (!Number.isInteger(level) || level < 1 || level > RULES.radii.length) throw new Error("Invalid level");
    const piece = { id: this.nextId++, level, bornFrame, overFrames: 0 };
    this.pieces.set(piece.id, piece);
    this.hud.highest = Math.max(this.hud.highest, level);
    return piece;
  }
  /** Stable greedy matching; newly merged pieces are absent from this frame's candidates. */
  mergePairs(candidates: readonly (readonly [number, number])[]) {
    const used = new Set<number>();
    const result: [number, number][] = [];
    const sorted = candidates.map(([a, b]) => [Math.min(a, b), Math.max(a, b)] as const)
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (const [a, b] of sorted) {
      const left = this.pieces.get(a), right = this.pieces.get(b);
      if (a === b || used.has(a) || used.has(b) || !left || !right || left.level !== right.level || left.level === RULES.radii.length) continue;
      used.add(a); used.add(b); result.push([a, b]);
    }
    return result;
  }
  merge(a: number, b: number): Piece | null {
    const left = this.pieces.get(a), right = this.pieces.get(b);
    if (a === b || !left || !right || left.level !== right.level || left.level >= RULES.radii.length) return null;
    this.pieces.delete(a); this.pieces.delete(b);
    // Merging does not grant another birth exemption or reset an existing danger timer.
    const piece = this.spawn(left.level + 1, this.frame - RULES.birthGraceFrames);
    piece.overFrames = Math.max(left.overFrames, right.overFrames);
    this.hud.score += mergePoints(piece.level);
    this.publish();
    return piece;
  }
  /** Called AFTER all merges. Each piece owns its continuous overflow timer. */
  checkOverflow(tops: ReadonlyMap<number, number>) {
    if (this.hud.status !== "running") return;
    let warning = false;
    for (const piece of this.pieces.values()) {
      const top = tops.get(piece.id);
      if (top === undefined) continue;
      if (this.frame - piece.bornFrame < RULES.birthGraceFrames || top >= RULES.failY) piece.overFrames = 0;
      else piece.overFrames++;
      warning ||= piece.overFrames > 0;
      if (piece.overFrames >= RULES.overflowFrames) this.hud.status = "ended";
    }
    if (warning !== this.hud.warning || this.hud.status === "ended") {
      this.hud.warning = warning;
      this.publish();
    }
  }
}
