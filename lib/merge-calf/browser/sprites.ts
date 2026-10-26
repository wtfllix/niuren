export type SpriteId =
  | "combo-label"
  | "multiply"
  | "sparkle-star"
  | "merge-ring"
  | "burst-rays"
  | `digit-${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`;

export const SPRITE_IDS: readonly SpriteId[] = [
  "combo-label", "multiply",
  "digit-0", "digit-1", "digit-2", "digit-3", "digit-4", "digit-5", "digit-6", "digit-7", "digit-8", "digit-9",
  "sparkle-star", "merge-ring", "burst-rays",
];

export const SPRITE_BASE = "/images/games/merge-calf/effects/combo-v1";

export type Sprite = { image: HTMLImageElement; width: number; height: number };

/**
 * Shared sprite cache: restarts reuse the same decoded images instead of
 * downloading them again. Load failures only disable the richer artwork.
 */
export class SpriteBank {
  private readonly sprites = new Map<SpriteId, Sprite>();
  private readonly failed = new Set<SpriteId>();
  readonly ready: Promise<void>;

  constructor(base = SPRITE_BASE) {
    if (typeof window === "undefined" || typeof Image === "undefined") {
      this.ready = Promise.resolve();
      return;
    }
    this.ready = Promise.all(SPRITE_IDS.map((id) => new Promise<void>((resolve) => {
      const image = new Image();
      image.decoding = "async";
      image.onload = () => {
        if (image.naturalWidth > 0 && image.naturalHeight > 0) {
          this.sprites.set(id, { image, width: image.naturalWidth, height: image.naturalHeight });
        } else {
          this.failed.add(id);
        }
        resolve();
      };
      image.onerror = () => { this.failed.add(id); resolve(); };
      image.src = `${base}/${id}.png`;
    }))).then(() => undefined);
  }

  get(id: SpriteId): Sprite | null {
    return this.sprites.get(id) ?? null;
  }

  has(id: SpriteId): boolean {
    return this.sprites.has(id);
  }

  failedIds(): SpriteId[] {
    return [...this.failed];
  }

  /** Draw centered at cx/cy, preserving the sprite's aspect ratio. */
  draw(ctx: CanvasRenderingContext2D, id: SpriteId, cx: number, cy: number, height: number, alpha = 1, rotation = 0) {
    const sprite = this.sprites.get(id);
    if (!sprite) return false;
    const width = sprite.width / sprite.height * height;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, cy);
    ctx.rotate(rotation);
    ctx.drawImage(sprite.image, -width / 2, -height / 2, width, height);
    ctx.restore();
    return true;
  }
}

let shared: SpriteBank | null = null;

/** Null during SSR/Node tests; the caller keeps procedural fallbacks. */
export function getSpriteBank(): SpriteBank | null {
  if (typeof window === "undefined") return null;
  shared ??= new SpriteBank();
  return shared;
}
