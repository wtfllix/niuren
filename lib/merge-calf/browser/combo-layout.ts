import { RULES } from "../core/rules";

/** Logical units from the master pack; exported sprites keep the same ratios. */
export const COMBO_LAYOUT = {
  digitHeight: 100,
  labelHeight: 92,
  multiplyHeight: 60,
  gap: 5,
  maxHeight: 52,
  maxWidthRatio: 0.7,
  animationFrames: 54,
} as const;

export type ComboPart = {
  id: string;
  /** Left edge relative to the combo's horizontal center. */
  x: number;
  /** Top edge relative to the combo's bottom baseline (always <= 0). */
  y: number;
  width: number;
  height: number;
};

export type ComboLayout = { width: number; height: number; parts: ComboPart[] };

/**
 * Compose "连击 × digits" from visible-region aspect ratios. No sourceRect is
 * reused: callers pass the exported sprite dimensions, so this layout is valid
 * for the cropped web assets.
 */
export function comboLayout(
  count: number,
  aspect: (id: string) => { width: number; height: number } | null,
  boardWidth: number = RULES.width,
): ComboLayout | null {
  const digits = String(Math.max(2, Math.floor(count))).split("");
  const ids = ["combo-label", "multiply", ...digits.map((digit) => `digit-${digit}`)];
  const units = ids.map((id) => id === "combo-label"
    ? COMBO_LAYOUT.labelHeight
    : id === "multiply" ? COMBO_LAYOUT.multiplyHeight : COMBO_LAYOUT.digitHeight);
  const widths: number[] = [];
  for (const id of ids) {
    const size = aspect(id);
    if (!size || size.height <= 0 || size.width <= 0) return null;
    widths.push(units[widths.length] * (size.width / size.height));
  }
  const total = widths.reduce((sum, width) => sum + width, 0) + COMBO_LAYOUT.gap * (ids.length - 1);
  if (!Number.isFinite(total) || total <= 0) return null;
  const scale = Math.min(COMBO_LAYOUT.maxHeight / COMBO_LAYOUT.digitHeight, boardWidth * COMBO_LAYOUT.maxWidthRatio / total);
  if (!Number.isFinite(scale) || scale <= 0) return null;

  const height = COMBO_LAYOUT.digitHeight * scale;
  let x = -total * scale / 2;
  const parts = ids.map((id, index) => {
    const partHeight = units[index] * scale;
    const width = widths[index] * scale;
    const part = { id, x, y: height - partHeight, width, height: partHeight };
    x += width + COMBO_LAYOUT.gap * scale;
    return part;
  });
  return { width: total * scale, height, parts };
}

export const COMBO_RAY = {
  /** Ray height relative to the last digit's visible height. */
  heightRatio: 0.8,
  /** Gap between digit's right visible edge and the ray's left edge. */
  gapRatio: 0.08,
  /** Ray center sits this fraction of a digit height above the baseline. */
  centerRatio: 1.02,
  /** Include the combo overshoot when checking the right edge of the board. */
  overshoot: 1.08,
  margin: 8,
} as const;

export type ComboRayPlacement = {
  /** Center relative to the combo's horizontal center. */
  x: number;
  /** Center relative to the combo's bottom baseline (negative = above). */
  y: number;
  width: number;
  height: number;
  gap: number;
};

/**
 * Rays attach to the last digit's actual visible bounds, not to the group
 * center. They sit in the upper-right, tips (image left) facing the digit;
 * the bottom edge stays above the right-side star. Returns null when even the
 * max overshoot would leave the board.
 */
export function comboRayPlacement(
  layout: ComboLayout,
  rayAspect: number,
  boardWidth: number = RULES.width,
): ComboRayPlacement | null {
  const digit = layout.parts.at(-1);
  if (!digit || !digit.id.startsWith("digit-") || !(rayAspect > 0)) return null;
  const gap = digit.height * COMBO_RAY.gapRatio;
  const height = digit.height * COMBO_RAY.heightRatio;
  const width = height * rayAspect;
  const left = digit.x + digit.width + gap;
  const right = left + width;
  if (boardWidth / 2 + right * COMBO_RAY.overshoot > boardWidth - COMBO_RAY.margin) return null;
  return {
    x: left + width / 2,
    y: -digit.height * COMBO_RAY.centerRatio,
    width,
    height,
    gap,
  };
}
