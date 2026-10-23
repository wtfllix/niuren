export const RULES = {
  version: "merge-calf-prototype-1",
  width: 480,
  height: 720,
  wall: 8,
  spawnY: 64,
  failY: 120,
  stepMs: 1000 / 60,
  cooldownFrames: 24,
  birthGraceFrames: 60,
  overflowFrames: 120,
  positionScale: 16,
  radii: [14, 19, 25, 32, 40, 49, 59, 70, 82, 95, 110],
  spawnWeights: [35, 30, 20, 10, 5],
} as const;

export const LEVEL_COLORS = ["#e6ba70", "#b7ce85", "#e49b7e", "#89beb2", "#b6a3ce", "#e1bf50", "#84ad75", "#d87e68", "#7da8c3", "#c88bb0", "#d69945"] as const;
export const radiusFor = (level: number) => RULES.radii[level - 1];
export const mergePoints = (level: number) => level * (level - 1) / 2;
export function quantizeX(x: number, level: number) {
  const margin = RULES.wall + radiusFor(level);
  return Math.round(Math.max(margin, Math.min(RULES.width - margin, x)) * RULES.positionScale);
}

/** Local generator state: visual effects and other sessions cannot consume it. */
export function levelGenerator(seed: string) {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ state >>> 15, state | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    let pick = ((value ^ value >>> 14) >>> 0) / 4294967296 * 100;
    for (let i = 0; i < RULES.spawnWeights.length; i++) {
      pick -= RULES.spawnWeights[i];
      if (pick < 0) return i + 1;
    }
    return 1;
  };
}
