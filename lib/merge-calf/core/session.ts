import { DEFAULT_PROFILE, type GameProfile } from "./profiles";
import { clearRecoveryFor, CLEAR_RULES, levelGenerator, mergePoints, quantizeX, quantizeBombX, RULES } from "./rules";
import type { MergeCalfRun } from "./score";
import { ComboCounter, type ComboState } from "./combo";

export type GameStatus = "ready" | "running" | "paused" | "ended";
export type DropInput = { frame: number; xQ: number; kind?: "bomb" };
export type Piece = { id: number; level: number; bornFrame: number; overFrames: number };
export type Bomb = { kind: "bomb"; bornFrame: number };
export type SpawnedDrop = { kind: "calf"; piece: Piece; input: DropInput } | { kind: "bomb"; bomb: Bomb; input: DropInput };
export type ClearHud = {
  available: number;
  purchases: number;
  uses: number;
  nextPrice: number | null;
  canBuy: boolean;
  maxed: boolean;
  armed: boolean;
  inFlight: boolean;
};
export type Hud = { status: GameStatus; score: number; current: number; next: number; highest: number; warning: boolean; clear: ClearHud };

/** Rules and input log only. No React, DOM, physics-engine globals or network. */
export class GameSession {
  readonly runId = crypto.randomUUID();
  private readonly cleared = Array.from({ length: RULES.radii.length + 1 }, () => 0);
  readonly pieces = new Map<number, Piece>();
  readonly inputs: DropInput[] = [];
  readonly rulesVersion: string;
  frame = 0;
  private nextId = 1;
  private lastDrop = -RULES.cooldownFrames;
  private pending: { xQ: number; kind: "calf" | "bomb" } | null = null;
  private armed = false;
  bomb: Bomb | null = null;
  private readonly generate: () => number;
  private hud: Hud;
  private readonly comboCounter = new ComboCounter();
  private lastComboState: ComboState | null = null;
  private clearAvailable: number = CLEAR_RULES.freeUses;
  private clearPurchases = 0;
  private clearUses = 0;
  /** Public ledger for score verification: merges[k] produced a level-k calf. */
  readonly mergeCounts: number[] = Array.from({ length: RULES.radii.length + 1 }, () => 0);
  clearGain = 0;
  spent = 0;
  constructor(
    readonly seed: string,
    private readonly notify: (hud: Hud) => void = () => {},
    readonly profile: GameProfile = DEFAULT_PROFILE,
    private readonly now: () => number = () => typeof performance === "undefined" ? Date.now() : performance.now(),
  ) {
    this.rulesVersion = profile.version;
    this.generate = levelGenerator(seed, profile);
    this.hud = {
      status: "ready", score: 0, current: this.generate(), next: this.generate(), highest: 1, warning: false,
      clear: { available: CLEAR_RULES.freeUses, purchases: 0, uses: 0, nextPrice: CLEAR_RULES.prices[0], canBuy: false, maxed: false, armed: false, inFlight: false },
    };
  }
  snapshot(): Hud { return { ...this.hud, clear: { ...this.hud.clear } }; }
  /** Final score with the ledger that lets the server rebuild it. */
  summary(): MergeCalfRun {
    return {
      runId: this.runId,
      drops: this.inputs.filter((input) => input.kind !== "bomb").length,
      cleared: [...this.cleared],
      clearUses: this.clearUses,
      score: this.hud.score,
      highestLevel: this.hud.highest,
      frames: this.frame,
      merges: [...this.mergeCounts],
      clearGain: this.clearGain,
      spent: this.spent,
      comboHits: this.comboCounter.hitCounts(),
      seed: this.seed,
      profile: this.profile.id,
      ruleVersion: this.rulesVersion,
    };
  }
  private clearState(): ClearHud {
    const nextPrice = this.clearPurchases < CLEAR_RULES.maxPurchases ? CLEAR_RULES.prices[this.clearPurchases] : null;
    const canBuy = this.hud.status === "running"
      && this.clearAvailable === 0
      && !this.armed && !this.bomb
      && nextPrice !== null
      && this.hud.score >= nextPrice;
    return {
      available: this.clearAvailable,
      purchases: this.clearPurchases,
      uses: this.clearUses,
      nextPrice,
      canBuy,
      maxed: nextPrice === null,
      armed: this.armed,
      inFlight: this.bomb !== null,
    };
  }
  private publish() {
    this.hud.clear = this.clearState();
    this.notify(this.snapshot());
  }
  play() {
    if (this.hud.status === "ready" || this.hud.status === "paused") {
      this.hud.status = "running";
      this.publish();
    }
  }
  pause() {
    this.pending = null;
    this.armed = false;
    if (this.hud.status !== "running") return;
    this.hud.status = "paused";
    this.publish();
  }
  /** Settle the current position exactly once; unfinished bombs do not award points. */
  finish() {
    if (this.hud.status !== "running" && this.hud.status !== "paused") return false;
    this.hud.status = "ended";
    this.hud.warning = false;
    this.discardBomb();
    this.publish();
    return true;
  }
  queueDrop(x: number) {
    if (!Number.isFinite(x) || this.hud.status !== "running" || this.pending !== null || this.frame + 1 - this.lastDrop < RULES.cooldownFrames) return false;
    if (this.armed && (!this.hasClear() || this.bomb)) return false;
    this.pending = { xQ: this.armed ? quantizeBombX(x) : quantizeX(x, this.hud.current, this.profile), kind: this.armed ? "bomb" : "calf" };
    return true;
  }
  advance(): SpawnedDrop | null {
    if (this.hud.status !== "running") return null;
    this.frame++;
    if (this.pending === null) return null;
    const pending = this.pending;
    const input: DropInput = { frame: this.frame, xQ: pending.xQ, ...(pending.kind === "bomb" ? { kind: "bomb" as const } : {}) };
    this.inputs.push(input);
    this.pending = null;
    this.lastDrop = this.frame;
    if (pending.kind === "bomb") {
      this.bomb = { kind: "bomb", bornFrame: this.frame };
      this.armed = false;
      this.clearAvailable -= 1;
      this.clearUses += 1;
      this.publish();
      // Keep current/next and RNG completely untouched, including the calf id sequence.
      return { kind: "bomb", bomb: this.bomb, input };
    }
    const piece = this.spawn(this.hud.current);
    this.hud.current = this.hud.next;
    this.hud.next = this.generate();
    this.publish();
    return { kind: "calf", piece, input };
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
    this.mergeCounts[piece.level] += 1;
    this.hud.score += mergePoints(piece.level);
    this.lastComboState = this.comboCounter.merge(this.now());
    this.publish();
    return piece;
  }
  comboState() {
    return this.lastComboState ? { ...this.lastComboState } : null;
  }
  /** Buy one held clear when none is held; price index follows successful purchases. */
  buyClear(): boolean {
    if (this.hud.status !== "running" || this.clearAvailable > 0 || this.armed || this.bomb || this.pending || this.clearPurchases >= CLEAR_RULES.maxPurchases) return false;
    const price = CLEAR_RULES.prices[this.clearPurchases];
    if (this.hud.score < price) return false;
    this.hud.score -= price;
    this.spent += price;
    this.clearAvailable = 1;
    this.clearPurchases += 1;
    this.publish();
    return true;
  }

  hasClear(): boolean {
    return this.hud.status === "running" && this.clearAvailable > 0;
  }

  toggleBomb(): boolean {
    if (this.hud.status !== "running" || this.bomb || this.pending || !this.hasClear()) return false;
    this.armed = !this.armed;
    this.publish();
    return true;
  }

  /** End/dispose never award delayed explosion points. Pause retains a flying body. */
  discardBomb() {
    this.armed = false;
    this.bomb = null;
    this.pending = null;
    this.hud.clear = this.clearState();
  }

  /**
   * Settle one flying bomb at a safe step boundary, including an empty explosion.
   * Its opportunity was already consumed at launch. Duplicate callbacks cannot pay twice.
   */
  explodeBomb(ids: readonly number[]): { points: number; pieces: Piece[] } | null {
    if (this.hud.status !== "running" || !this.bomb) return null;
    this.bomb = null;
    const selected: Piece[] = [];
    const seen = new Set<number>();
    for (const id of ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const piece = this.pieces.get(id);
      if (piece) selected.push(piece);
    }
    const points = selected.reduce((sum, piece) => sum + clearRecoveryFor(piece.level), 0);
    for (const piece of selected) { this.pieces.delete(piece.id); this.cleared[piece.level]++; }
    this.clearGain += points;
    this.hud.score += points;
    this.publish();
    return { points, pieces: selected };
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
      if (this.hud.status === "ended") this.discardBomb();
      this.hud.warning = warning;
      this.publish();
    }
  }
}
