import { RULES } from "../core/rules";

/** Map a CSS pointer position to board logical coordinates (DPR independent). */
export function boardPoint(clientX: number, clientY: number, rect: { left: number; top: number; width: number; height: number }) {
  if (rect.width <= 0 || rect.height <= 0) return { x: RULES.width / 2, y: RULES.height / 2 };
  return {
    x: Math.max(0, Math.min(RULES.width, (clientX - rect.left) / rect.width * RULES.width)),
    y: Math.max(0, Math.min(RULES.height, (clientY - rect.top) / rect.height * RULES.height)),
  };
}
