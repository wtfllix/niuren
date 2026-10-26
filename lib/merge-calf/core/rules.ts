import { BOARD_WIDTH, DEFAULT_PROFILE, type GameProfile } from "./profiles";

export const RULES = {
  version: DEFAULT_PROFILE.version,
  width: BOARD_WIDTH,
  height: 720,
  wall: 8,
  spawnY: 64,
  failY: 120,
  stepMs: 1000 / 60,
  cooldownFrames: 24,
  birthGraceFrames: 60,
  overflowFrames: 120,
  positionScale: 16,
  radii: DEFAULT_PROFILE.radii,
  spawnWeights: DEFAULT_PROFILE.spawnWeights,
} as const;

/** Range-clear tool. Radius is derived from the playable interior width. */
export const CLEAR_RULES = {
  freeUses: 1,
  maxPurchases: 3,
  prices: [50, 100, 150] as const,
  radiusRatio: 0.18,
} as const;

export const clearRadius = (RULES.width - RULES.wall * 2) * CLEAR_RULES.radiusRatio;
export const clearRecoveryFor = (level: number) => level;

/** Bomb-only body material and simulation-time fallback; calf material is unchanged. */
export const BOMB_RULES = {
  radius: 18,
  mass: 1.2,
  restitution: 0.12,
  friction: 0.3,
  frictionStatic: 0.5,
  frictionAir: 0.006,
  slop: 0.02,
  fuseFrames: 60 * 12,
} as const;

export function quantizeBombX(x: number) {
  const margin = RULES.wall + BOMB_RULES.radius;
  return Math.round(Math.max(margin, Math.min(RULES.width - margin, x)) * RULES.positionScale);
}

export const LEVEL_COLORS = ["#e6ba70", "#b7ce85", "#e49b7e", "#89beb2", "#b6a3ce", "#e1bf50", "#84ad75", "#d87e68", "#7da8c3", "#c88bb0", "#d69945"] as const;
export const radiusFor = (level: number, profile: GameProfile = DEFAULT_PROFILE) => profile.radii[level - 1];
export const mergePoints = (level: number) => level * (level - 1) / 2;
export function quantizeX(x: number, level: number, profile: GameProfile = DEFAULT_PROFILE) {
  const margin = RULES.wall + radiusFor(level, profile);
  // Keep the 1/16 input grid inside fractional-radius walls; A remains bit-for-bit identical.
  return Math.max(Math.ceil(margin * RULES.positionScale), Math.min(Math.floor((RULES.width - margin) * RULES.positionScale), Math.round(x * RULES.positionScale)));

}

/** Local generator state: visual effects and other sessions cannot consume it. */
export function gameplayRandom(seed: string) {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ state >>> 15, state | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

/** One underlying random sample per ordinary queue entry, identical across profiles. */
export function levelGenerator(seed: string, profile: GameProfile = DEFAULT_PROFILE) {
  const random = gameplayRandom(seed);
  return () => {
    let pick = random() * 100;
    for (let i = 0; i < profile.spawnWeights.length; i++) {
      pick -= profile.spawnWeights[i];
      if (pick < 0) return i + 1;
    }
    return 1;
  };
}
