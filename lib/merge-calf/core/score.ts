import { CLEAR_RULES, levelGenerator, mergePoints, RULES } from "./rules";
import { DEFAULT_PROFILE, PROFILES, type ProfileId } from "./profiles";
import { COMBO_STATS_BINS } from "./combo";

/** One finished run exactly as the browser tallies it; every field is derived from GameSession. */
export type MergeCalfRun = {
  runId: string;
  drops: number;
  cleared: readonly number[];
  clearUses: number;
  score: number;
  highestLevel: number;
  frames: number;
  merges: readonly number[];
  clearGain: number;
  spent: number;
  /** Optional for pending runs created before combo analytics shipped. */
  comboHits?: readonly number[];
  seed: string;
  profile: ProfileId;
  ruleVersion: string;
};

export type MergeCalfRunFailure = { ok: false; field: keyof MergeCalfRun | "run"; message: string };
export type MergeCalfRunCheck = { ok: true } | MergeCalfRunFailure;

/** Level index 0 is unused: merges[k] counts merges that produced a level-k calf. */
export const MERGE_CALF_MERGE_SLOTS = RULES.radii.length + 1;
// Six hours of simulation at 60 Hz; pausing never consumes simulation frames.
export const MERGE_CALF_MAX_FRAMES = 60 * 60 * 60 * 6;
export const MERGE_CALF_MAX_MERGES_PER_LEVEL = 4000;
export const MERGE_CALF_BOARD_LIMIT = 20;
export const MERGE_CALF_SUBMIT_LIMIT = 10;

/** Purchases are sequential, so a run can only have spent one of these cumulative totals. */
export const MERGE_CALF_SPENT_TOTALS: readonly number[] = CLEAR_RULES.prices.reduce<number[]>(
  (totals, price) => [...totals, totals[totals.length - 1] + price],
  [0],
);

const PROFILE_BY_VERSION = new Map(Object.values(PROFILES).map((profile) => [profile.version, profile]));

export function mergeCalfExpectedScore(merges: readonly number[], clearGain: number, spent: number) {
  let score = clearGain - spent;
  for (let level = 2; level < merges.length; level++) score += (merges[level] ?? 0) * mergePoints(level);
  return score;
}

/** Upper bound on every calf a run can have created; one drop needs a full cooldown. */
export function mergeCalfSpawnBound(frames: number) {
  return Math.floor(frames / RULES.cooldownFrames) + 1;
}

export function emptyMergeCalfRun(seed = ""): MergeCalfRun {
  return {
    runId: crypto.randomUUID(),
    drops: 0,
    cleared: Array.from({ length: MERGE_CALF_MERGE_SLOTS }, () => 0),
    clearUses: 0,
    score: 0,
    highestLevel: 1,
    frames: 0,
    merges: Array.from({ length: MERGE_CALF_MERGE_SLOTS }, () => 0),
    clearGain: 0,
    spent: 0,
    comboHits: Array.from({ length: COMBO_STATS_BINS }, () => 0),
    seed,
    profile: DEFAULT_PROFILE.id,
    ruleVersion: DEFAULT_PROFILE.version,
  };
}

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

/**
 * Checks structural consistency and resource conservation against the seeded spawn sequence. This does not
 * prove collisions or timing: competitive anti-cheat requires authoritative replay.
 */
export function validateMergeCalfRun(run: MergeCalfRun): MergeCalfRunCheck {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(run.runId)) return { ok: false, field: "runId", message: "对局编号无效。" };
  if (!isInteger(run.score) || run.score < 0 || run.score > 1_000_000) return { ok: false, field: "score", message: "成绩数值无效。" };
  if (!isInteger(run.highestLevel) || run.highestLevel < 1 || run.highestLevel > RULES.radii.length) return { ok: false, field: "highestLevel", message: "最高等级无效。" };
  if (!isInteger(run.frames) || run.frames < 0 || run.frames > MERGE_CALF_MAX_FRAMES) return { ok: false, field: "frames", message: "对局时长无效。" };
  if (!Array.isArray(run.merges) || run.merges.length !== MERGE_CALF_MERGE_SLOTS) return { ok: false, field: "merges", message: "合成记录无效。" };
  if (!isInteger(run.clearGain) || run.clearGain < 0 || run.clearGain > RULES.radii.length * MERGE_CALF_MAX_MERGES_PER_LEVEL) return { ok: false, field: "clearGain", message: "清除得分无效。" };
  if (!isInteger(run.spent) || !MERGE_CALF_SPENT_TOTALS.includes(run.spent)) return { ok: false, field: "spent", message: "道具消耗无效。" };
  if (typeof run.seed !== "string" || run.seed.length < 1 || run.seed.length > 128) return { ok: false, field: "seed", message: "对局种子无效。" };
  const profile = PROFILE_BY_VERSION.get(run.ruleVersion);
  if (!profile || profile.id !== run.profile) return { ok: false, field: "ruleVersion", message: "规则版本无效。" };

  for (let level = 0; level < run.merges.length; level++) {
    const count = run.merges[level];
    if (!isInteger(count) || count < 0 || count > MERGE_CALF_MAX_MERGES_PER_LEVEL) return { ok: false, field: "merges", message: "合成记录无效。" };
    // Merges only ever produce level 2 and above; level 11 is final and cannot merge onward.
    if (level < 2 && count !== 0) return { ok: false, field: "merges", message: "合成记录无效。" };
    if (level > run.highestLevel && count !== 0) return { ok: false, field: "merges", message: "合成记录与最高等级不一致。" };
  }

  const spawned = mergeCalfSpawnBound(run.frames);
  let merges = 0;
  for (const count of run.merges) merges += count;
  if (merges > spawned) return { ok: false, field: "merges", message: "合成次数超出对局时长上限。" };
  if (run.comboHits !== undefined) {
    if (!Array.isArray(run.comboHits) || run.comboHits.length !== COMBO_STATS_BINS
      || run.comboHits.some((count) => !isInteger(count) || count < 0)
      || run.comboHits[0] !== 0
      || run.comboHits.reduce((sum, count) => sum + count, 0) !== merges) {
      return { ok: false, field: "comboHits", message: "连击统计无效。" };
    }
  }
  if (run.highestLevel > 5 && run.merges[run.highestLevel] === 0) return { ok: false, field: "highestLevel", message: "最高等级缺少对应合成记录。" };
  if (run.clearGain > RULES.radii.length * spawned) return { ok: false, field: "clearGain", message: "清除得分超出对局时长上限。" };

  if (!isInteger(run.drops) || run.drops < 1 || run.drops > spawned) return { ok: false, field: "drops", message: "投放次数无效。" };
  const purchases = MERGE_CALF_SPENT_TOTALS.indexOf(run.spent);
  if (!isInteger(run.clearUses) || run.clearUses < purchases || run.clearUses > purchases + CLEAR_RULES.freeUses
    || run.drops + run.clearUses > spawned) return { ok: false, field: "clearUses", message: "清除次数与购买记录不一致。" };
  if (!Array.isArray(run.cleared) || run.cleared.length !== MERGE_CALF_MERGE_SLOTS
    || run.cleared.some((count) => !isInteger(count) || count < 0 || count > spawned) || run.cleared[0] !== 0) {
    return { ok: false, field: "cleared", message: "清除记录无效。" };
  }
  const inventory = Array.from({ length: MERGE_CALF_MERGE_SLOTS }, () => 0);
  const generate = levelGenerator(run.seed, profile);
  let highest = 1;
  for (let i = 0; i < run.drops; i++) { const level = generate(); inventory[level]++; highest = Math.max(highest, level); }
  let clearPoints = 0;
  for (let level = 1; level < inventory.length; level++) {
    // Each level-k merge consumes exactly two level-(k-1) pieces.
    const available = inventory[level] + run.merges[level] - 2 * (run.merges[level + 1] ?? 0);
    if (available < run.cleared[level]) return { ok: false, field: "merges", message: "合成或清除消耗了未生成的牛崽。" };
    if (run.merges[level] > 0) highest = Math.max(highest, level);
    clearPoints += run.cleared[level] * level;
  }
  if (highest !== run.highestLevel) return { ok: false, field: "highestLevel", message: "最高等级与生成记录不一致。" };
  if (clearPoints !== run.clearGain || (clearPoints > 0 && run.clearUses === 0)) return { ok: false, field: "clearGain", message: "清除收益与清除记录不一致。" };

  const expected = mergeCalfExpectedScore(run.merges, run.clearGain, run.spent);
  if (expected !== run.score) return { ok: false, field: "score", message: "成绩与合成记录不一致。" };
  if (run.score <= 0) return { ok: false, field: "score", message: "本局没有可上榜的成绩。" };
  return { ok: true };
}
