import { ComboCounter, COMBO_WINDOW_FRAMES } from "./combo";
import { LEVEL_COLORS, RULES } from "../core/rules";
import { COMBO_LAYOUT, comboLayout, comboRayPlacement, type ComboLayout } from "./combo-layout";
import type { SpriteBank, SpriteId } from "./sprites";

/**
 * Visual-only feedback. Nothing in this module may spawn, merge, score or move
 * a physics body; it only consumes events that already happened and paints.
 */

export const EFFECT_RULES = {
  impactMinSpeed: 2.2,
  impactCooldownFrames: 10,
  squashFrames: 9,
  squashMin: 0.045,
  squashMax: 0.15,
  spawnFrames: 16,
  spawnStartScale: 0.7,
  spawnPeakScale: 1.075,
  particleLifeMin: 18,
  particleLifeMax: 40,
  particleGravity: 0.11,
  particleDrag: 0.985,
  maxParticles: 140,
  maxFloats: 8,
  maxRings: 12,
  comboWindowFrames: COMBO_WINDOW_FRAMES,
  floatFrames: 46,
} as const;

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
};

type Particle = {
  x: number; y: number; vx: number; vy: number;
  size: number; life: number; maxLife: number;
  color: string; kind: "star" | "dot";
  rot: number; spin: number;
};

type Ring = {
  x: number; y: number; start: number; duration: number;
  radius: number; color: string; width: number; glow: boolean;
  sprite?: "merge-ring";
};

type FloatText = {
  x: number; y: number; text: string; start: number; duration: number; color: string; size: number;
};

type Squash = { start: number; angle: number; strength: number };
type Spawn = { start: number; level: number };
type Combo = { count: number; lastFrame: number; shownFrame: number };

const CREAM = "#fff6e3";
const GOLD = "#eecb74";
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
const easeInOut = (t: number) => t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;

function hashSeed(seed: string) {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return state >>> 0;
}

/** Visual-only PRNG. Never shares state with the gameplay generator. */
function visualRandom(seed: string) {
  let state = hashSeed(seed);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ state >>> 15, state | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

export class Effects {
  private frame = -1;
  private readonly comboCounter = new ComboCounter();
  private userEnabled: boolean;
  private reduced: boolean;
  private readonly random: () => number;
  private readonly sprites: SpriteBank | null;
  private readonly layouts = new Map<number, ComboLayout>();
  readonly squashes = new Map<number, Squash>();
  readonly spawns = new Map<number, Spawn>();
  particles: Particle[] = [];
  rings: Ring[] = [];
  floats: FloatText[] = [];
  combo: Combo | null = null;

  constructor(options: { seed?: string; enabled?: boolean; reduced?: boolean; sprites?: SpriteBank | null } = {}) {
    this.userEnabled = options.enabled !== false;
    this.reduced = options.reduced === true;
    this.sprites = options.sprites ?? null;
    this.random = visualRandom(`${options.seed ?? "effects"}:fx`);
  }

  get enabled() { return this.userEnabled && !this.reduced; }
  get reducedMotion() { return this.reduced; }
  get currentFrame() { return this.frame; }

  setEnabled(enabled: boolean) {
    this.userEnabled = enabled;
    if (!this.enabled) this.clearVisuals();
  }

  setReduced(reduced: boolean) {
    this.reduced = reduced;
    if (!this.enabled) this.clearVisuals();
  }

  clearVisuals() {
    this.particles = [];
    this.rings = [];
    this.floats = [];
    this.squashes.clear();
    this.spawns.clear();
    this.combo = null;
  }

  clear() {
    this.clearVisuals();
    this.comboCounter.clear();
    this.frame = -1;
    this.layouts.clear();
  }

  /** A real collision already resolved by Matter; only add paint. */
  impact(event: ImpactEvent) {
    if (!this.enabled || !Number.isFinite(event.speed) || event.speed < EFFECT_RULES.impactMinSpeed) return;
    const strength = EFFECT_RULES.squashMin
      + (EFFECT_RULES.squashMax - EFFECT_RULES.squashMin) * Math.min(1, (event.speed - EFFECT_RULES.impactMinSpeed) / 12);
    const angle = Math.atan2(event.ny, event.nx);
    for (const id of [event.a, event.b]) {
      if (id < 0) continue;
      const previous = this.squashes.get(id);
      if (previous && event.frame - previous.start < EFFECT_RULES.impactCooldownFrames) continue;
      this.squashes.set(id, { start: event.frame, angle, strength });
    }
  }

  /** The merged body already exists and is scored; this only decorates it. */
  merged(event: MergeEvent) {
    const combo = this.comboCounter.merge(event.frame);
    if (!this.enabled) return combo;
    for (const id of event.sources) {
      this.squashes.delete(id);
      this.spawns.delete(id);
    }
    this.spawns.set(event.id, { start: event.frame, level: event.level });
    const color = LEVEL_COLORS[event.level - 1] ?? GOLD;
    const artRing = this.sprites?.has("merge-ring") ?? false;

    const baseRadius = 30 + event.level * 5 + (event.newHighest ? 18 : 0);
    this.pushRing({
      x: event.x, y: event.y, start: event.frame,
      duration: event.newHighest ? 32 : 22,
      radius: baseRadius,
      color: event.newHighest ? GOLD : color, width: event.newHighest ? 5 : 3.5,
      glow: !artRing && event.newHighest,
      sprite: artRing ? "merge-ring" : undefined,
    });
    if (event.newHighest) {
      if (artRing) {
        this.pushRing({
          x: event.x, y: event.y, start: event.frame, duration: 36, radius: baseRadius * 1.35,
          color: GOLD, width: 0, glow: false, sprite: "merge-ring",
        });
      } else {
        this.pushRing({
          x: event.x, y: event.y, start: event.frame, duration: 18,
          radius: 46 + event.level * 3, color: CREAM, width: 0, glow: true,
        });
      }
    } else if (!artRing && event.level >= 5) {
      this.pushRing({
        x: event.x, y: event.y, start: event.frame, duration: 18,
        radius: 46 + event.level * 3, color: CREAM, width: 0, glow: true,
      });
    }

    const count = Math.min(28, 5 + event.level * 2 + (event.newHighest ? 9 : 0));
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= EFFECT_RULES.maxParticles) break;
      const angle = this.random() * Math.PI * 2;
      const speed = 1.1 + this.random() * (event.newHighest ? 4.4 : 3.4);
      const roll = this.random();
      const palette = [CREAM, CREAM, GOLD, color];
      this.particles.push({
        x: event.x + Math.cos(angle) * 4,
        y: event.y + Math.sin(angle) * 4,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 0.5,
        size: (event.newHighest ? 2.2 : 1.7) + this.random() * 2.1,
        life: 0,
        maxLife: EFFECT_RULES.particleLifeMin + this.random() * (EFFECT_RULES.particleLifeMax - EFFECT_RULES.particleLifeMin),
        color: palette[Math.floor(this.random() * palette.length)],
        kind: roll < 0.58 ? "star" : "dot",
        rot: this.random() * Math.PI * 2,
        spin: (this.random() - 0.5) * 0.24,
      });
    }

    this.pushFloat({
      x: event.x, y: event.y - 12, start: event.frame,
      duration: EFFECT_RULES.floatFrames,
      text: `+${event.points}`,
      color: event.newHighest ? "#b57b1f" : "#3c5b75",
      size: event.newHighest ? 19 : 16,
    });

    this.combo = { count: combo.count, lastFrame: combo.lastFrame, shownFrame: combo.shownFrame };
    return combo;
  }

  private pushRing(ring: Ring) {
    if (this.rings.length >= EFFECT_RULES.maxRings) this.rings.shift();
    this.rings.push(ring);
  }

  private pushFloat(float: FloatText) {
    if (this.floats.length >= EFFECT_RULES.maxFloats) this.floats.shift();
    this.floats.push(float);
  }

  update(frame: number) {
    const previous = this.frame;
    this.frame = frame;
    if (!this.enabled) {
      if (previous !== frame) this.clearVisuals();
      return;
    }
    const dt = previous < 0 ? 0 : Math.max(0, Math.min(4, frame - previous));
    if (dt === 0) return;
    for (const particle of this.particles) {
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += EFFECT_RULES.particleGravity * dt;
      particle.vx *= EFFECT_RULES.particleDrag ** dt;
      particle.vy *= EFFECT_RULES.particleDrag ** dt;
      particle.rot += particle.spin * dt;
      particle.life += dt;
    }
    this.particles = this.particles.filter((particle) => particle.life < particle.maxLife);
    this.rings = this.rings.filter((ring) => frame - ring.start < ring.duration);
    this.floats = this.floats.filter((float) => frame - float.start < float.duration);
    if (this.combo && frame - this.combo.lastFrame > EFFECT_RULES.comboWindowFrames) this.combo = null;
  }

  /** Suppress a frozen combo badge when entering a tool mode. */
  clearCombo() { this.combo = null; }

  /** Drop per-entity paint for bodies deleted by a clear. */
  forget(ids: readonly number[]) {
    for (const id of ids) {
      this.squashes.delete(id);
      this.spawns.delete(id);
    }
  }

  /** Short local burst for a confirmed clear; never creates combo state. */
  clearBurst(event: { x: number; y: number; points: number; count: number }) {
    if (!this.enabled) return;
    const artRing = this.sprites?.has("merge-ring") ?? false;
    this.pushRing({
      x: event.x, y: event.y, start: this.frame, duration: 26,
      radius: 42 + event.count * 3, color: CREAM, width: 3.5, glow: false,
      sprite: artRing ? "merge-ring" : undefined,
    });
    const total = Math.min(16, 5 + event.count);
    for (let i = 0; i < total; i++) {
      if (this.particles.length >= EFFECT_RULES.maxParticles) break;
      const angle = this.random() * Math.PI * 2;
      const speed = 1.2 + this.random() * 2.6;
      this.particles.push({
        x: event.x + Math.cos(angle) * 4,
        y: event.y + Math.sin(angle) * 4,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 0.4,
        size: 1.8 + this.random() * 1.8,
        life: 0,
        maxLife: EFFECT_RULES.particleLifeMin + this.random() * 14,
        color: i % 3 === 0 ? GOLD : CREAM,
        kind: i % 4 === 0 ? "dot" : "star",
        rot: this.random() * Math.PI * 2,
        spin: (this.random() - 0.5) * 0.22,
      });
    }
    this.pushFloat({
      x: event.x, y: event.y - 10, start: this.frame, duration: EFFECT_RULES.floatFrames,
      text: `回收 +${event.points}`, color: "#2f7d5c", size: 16,
    });
  }

  /** Uniform pop for a freshly merged body. Always at least EFFECT_RULES.spawnStartScale. */
  spawnScale(id: number, frame: number) {
    const spawn = this.spawns.get(id);
    if (!spawn || !this.enabled) return 1;
    const t = (frame - spawn.start) / EFFECT_RULES.spawnFrames;
    if (t >= 1) { this.spawns.delete(id); return 1; }
    const start = EFFECT_RULES.spawnStartScale;
    const peak = EFFECT_RULES.spawnPeakScale;
    if (t < 0.5) return start + (peak - start) * easeOutCubic(t / 0.5);
    return peak - (peak - 1) * easeInOut((t - 0.5) / 0.5);
  }

  /** Compression along the collision normal; returns null once recovered. */
  squash(id: number, frame: number) {
    const state = this.squashes.get(id);
    if (!state || !this.enabled) return null;
    const t = (frame - state.start) / EFFECT_RULES.squashFrames;
    if (t >= 1) { this.squashes.delete(id); return null; }
    return { angle: state.angle, amount: state.strength * (1 - t) ** 2 };
  }

  drawBack(ctx: CanvasRenderingContext2D) {
    if (!this.enabled) return;
    for (const ring of this.rings) {
      const t = (this.frame - ring.start) / ring.duration;
      if (t < 0 || t > 1) continue;
      if (ring.sprite && this.sprites) {
        const alpha = Math.max(0, (1 - t) ** 1.4);
        const diameter = ring.radius * 2 * (0.62 + 0.78 * easeOutCubic(t));
        this.sprites.draw(ctx, ring.sprite, ring.x, ring.y, diameter, alpha, t * 0.25);
        continue;
      }
      if (ring.glow) {
        const radius = Math.max(2, ring.radius * easeOutCubic(t));
        const gradient = ctx.createRadialGradient(ring.x, ring.y, 0, ring.x, ring.y, radius);
        gradient.addColorStop(0, `rgba(255, 248, 226, ${0.5 * (1 - t)})`);
        gradient.addColorStop(0.6, `rgba(238, 203, 116, ${0.18 * (1 - t)})`);
        gradient.addColorStop(1, "rgba(238, 203, 116, 0)");
        ctx.fillStyle = gradient;
        ctx.beginPath(); ctx.arc(ring.x, ring.y, radius, 0, Math.PI * 2); ctx.fill();
        continue;
      }
      const radius = Math.max(2, ring.radius * easeOutCubic(t));
      ctx.save();
      ctx.globalAlpha = Math.max(0, (1 - t) ** 2);
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = Math.max(0.6, ring.width * (1 - t));
      ctx.beginPath(); ctx.arc(ring.x, ring.y, radius, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }

  drawFront(ctx: CanvasRenderingContext2D, includeCombo = true) {
    if (!this.enabled) return;
    for (const particle of this.particles) {
      const t = particle.life / particle.maxLife;
      const alpha = t < 0.65 ? 1 : (1 - (t - 0.65) / 0.35);
      const size = particle.size * (t < 0.2 ? 0.6 + t * 2 : 1 - (t - 0.2) * 0.55);
      if (size <= 0.2) continue;
      if (particle.kind === "star" && this.sprites?.has("sparkle-star")) {
        this.sprites.draw(ctx, "sparkle-star", particle.x, particle.y, size * 3.6, Math.max(0, alpha), particle.rot);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.fillStyle = particle.color;
      if (particle.kind === "star") this.star(ctx, particle.x, particle.y, size * 1.35, particle.rot);
      else { ctx.beginPath(); ctx.arc(particle.x, particle.y, size, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }

    for (const float of this.floats) {
      const t = (this.frame - float.start) / float.duration;
      if (t < 0 || t > 1) continue;
      ctx.save();
      ctx.globalAlpha = t < 0.6 ? 1 : (1 - t) / 0.4;
      ctx.font = `800 ${float.size}px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.lineWidth = 4; ctx.strokeStyle = "rgba(255, 253, 248, .9)";
      ctx.strokeText(float.text, float.x, float.y - t * 30);
      ctx.fillStyle = float.color;
      ctx.fillText(float.text, float.x, float.y - t * 30);
      ctx.restore();
    }

    if (includeCombo) this.drawCombo(ctx);
  }
  /** Viewport overlay; preserve art, animation and corrected ray placement. */
  drawCenteredCombo(ctx: CanvasRenderingContext2D, width: number, height: number, boardScale: number) {
    if (!this.enabled) return;
    ctx.save(); ctx.translate(width / 2, height / 2); ctx.scale(boardScale, boardScale);
    ctx.translate(-RULES.width / 2, -RULES.height / 2); this.drawCombo(ctx); ctx.restore();
  }

  private comboLayoutFor(count: number) {
    const cached = this.layouts.get(count);
    if (cached) return cached;
    if (!this.sprites) return null;
    const layout = comboLayout(count, (id) => {
      const sprite = this.sprites!.get(id as SpriteId);
      return sprite ? { width: sprite.width, height: sprite.height } : null;
    });
    if (layout) this.layouts.set(count, layout);
    return layout;
  }

  private drawCombo(ctx: CanvasRenderingContext2D) {
    const combo = this.combo;
    if (!combo || combo.count < 2) return;
    const age = this.frame - combo.shownFrame;
    if (age < 0 || age > COMBO_LAYOUT.animationFrames) return;
    const alpha = age > 42 ? Math.max(0, 1 - (age - 42) / 12) : Math.min(1, age / 4);
    const motion = age < 6
      ? 0.72 + 0.36 * easeOutCubic(age / 6)
      : age < 12 ? 1.08 - 0.08 * easeInOut((age - 6) / 6) : 1;
    const rise = age > 40 ? (age - 40) * 1.1 : 0;
    const centerY = RULES.height / 2 - rise;
    const layout = this.comboLayoutFor(combo.count);
    const art = layout && this.sprites?.has("combo-label") && this.sprites.has("multiply")
      && String(combo.count).split("").every((digit) => this.sprites!.has(`digit-${digit}` as SpriteId));
    if (!art || !layout) {
      this.drawComboFallback(ctx, combo.count, alpha, motion, centerY);
      return;
    }

    const bottom = centerY + layout.height / 2;
    this.drawComboDecorations(ctx, combo.count, layout, age, alpha, bottom);
    ctx.save();
    ctx.translate(RULES.width / 2, bottom);
    ctx.scale(motion, motion);
    this.drawComboRays(ctx, layout, alpha);
    for (const part of layout.parts) {
      this.sprites!.draw(ctx, part.id as SpriteId, part.x + part.width / 2, -part.height / 2, part.height, alpha, 0);
    }
    ctx.restore();
  }

  private drawComboRays(ctx: CanvasRenderingContext2D, layout: ComboLayout, alpha: number) {
    const sprite = this.sprites?.get("burst-rays");
    if (!sprite) return;
    const placement = comboRayPlacement(layout, sprite.width / sprite.height);
    if (!placement) return;
    // Drawn inside the combo transform so scale/move/fade are inherited.
    this.sprites!.draw(ctx, "burst-rays", placement.x, placement.y, placement.height, alpha, 0);
  }

  private drawComboDecorations(ctx: CanvasRenderingContext2D, count: number, layout: ComboLayout, age: number, alpha: number, bottom: number) {
    if (!this.sprites) return;
    const enter = Math.min(1, age / 5);
    const starCount = count >= 10 ? 6 : count >= 5 ? 4 : 2;
    const spots = [
      [-0.62, -0.55], [0.6, -0.42], [-0.42, -0.96], [0.46, -0.98], [0.02, -1.14], [-0.16, -0.76],
    ] as const;
    for (let index = 0; index < starCount; index++) {
      const [sx, sy] = spots[index];
      const size = (count >= 10 ? 19 : 15) + (index % 3) * 3;
      const drift = age * 0.28;
      this.sprites.draw(ctx, "sparkle-star",
        RULES.width / 2 + layout.width * sx,
        bottom + layout.height * sy - drift,
        size, alpha * enter * (0.78 + 0.22 * Math.sin(age * 0.4 + index)),
        index * 0.7 + age * 0.02);
    }
  }

  private drawComboFallback(ctx: CanvasRenderingContext2D, count: number, alpha: number, motion: number, centerY: number) {
    const width = 92 + Math.min(3, count) * 6;
    const x = RULES.width / 2;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(x, centerY); ctx.scale(motion, motion);
    ctx.fillStyle = "rgba(255, 251, 240, .94)";
    ctx.strokeStyle = GOLD; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(-width / 2, -16, width, 32, 16); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#9a6a1f";
    ctx.font = '800 15px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(`连击 ×${count}`, 0, 1);
    ctx.fillStyle = CREAM;
    this.star(ctx, -width / 2 + 10, 0, 5.5, 0.4);
    this.star(ctx, width / 2 - 10, 0, 5.5, 0.9);
    ctx.restore();
  }

  private star(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, rotation: number) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const angle = rotation + i * Math.PI / 5;
      const r = i % 2 === 0 ? radius : radius * 0.44;
      const px = x + Math.cos(angle) * r, py = y + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill();
  }
}
