import { randomUUID } from "node:crypto";
import { DEFAULT_PROFILE } from "@/lib/merge-calf/core/profiles";
import { levelGenerator } from "@/lib/merge-calf/core/rules";
import { mergeCalfExpectedScore, MERGE_CALF_MERGE_SLOTS, type MergeCalfRun } from "@/lib/merge-calf/core/score";

export function mergesAt(level: number, count: number) {
  const merges = Array.from({ length: MERGE_CALF_MERGE_SLOTS }, () => 0);
  merges[level] = count;
  return merges;
}

/** Consistent small seeded ledger; tests corrupt individual fields after construction. */
export function scoreRun(overrides: Partial<MergeCalfRun> = {}): MergeCalfRun {
  const merges = overrides.merges ?? mergesAt(5, 1);
  const drops = overrides.drops ?? 100;
  const profile = DEFAULT_PROFILE;
  const seed = overrides.seed ?? "score-fixture";
  const generate = levelGenerator(seed, profile);
  const highest = Math.max(1, ...Array.from({ length: drops }, generate), ...merges.map((count, level) => count ? level : 1));
  const clearGain = overrides.clearGain ?? 0;
  const spent = overrides.spent ?? 0;
  return {
    runId: randomUUID(), drops, cleared: mergesAt(0, 0), clearUses: 0,
    highestLevel: highest, frames: (drops + (overrides.clearUses ?? 0)) * 24, merges, clearGain, spent,
    score: mergeCalfExpectedScore(merges, clearGain, spent),
    seed, profile: profile.id, ruleVersion: profile.version,
    ...overrides,
  };
}
