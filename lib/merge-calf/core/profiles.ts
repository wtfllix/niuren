/** Fixed logical width: CSS and DPR never participate in experiment dimensions. */
export const BOARD_WIDTH = 480;
const originalRadii = Object.freeze([14, 19, 25, 32, 40, 49, 59, 70, 82, 95, 110]);
const referenceRadii = Object.freeze(Array.from({ length: 11 }, (_, i) => BOARD_WIDTH * (2 + 2 * (i + 1)) / 100));
const originalWeights = Object.freeze([35, 30, 20, 10, 5]);
const uniformWeights = Object.freeze([20, 20, 20, 20, 20]);
export type ProfileId = "A" | "B" | "C" | "D";
export type GameProfile = Readonly<{ id: ProfileId; version: string; label: string; radii: readonly number[]; spawnWeights: readonly number[] }>;
export const PROFILES: Readonly<Record<ProfileId, GameProfile>> = Object.freeze({
  A: Object.freeze({ id: "A", version: "merge-calf-prototype-1", label: "原尺寸 · 原权重", radii: originalRadii, spawnWeights: originalWeights }),
  B: Object.freeze({ id: "B", version: "merge-calf-pace-v1-B", label: "原尺寸 · 均匀生成", radii: originalRadii, spawnWeights: uniformWeights }),
  C: Object.freeze({ id: "C", version: "merge-calf-pace-v1-C", label: "参考尺寸 · 原权重", radii: referenceRadii, spawnWeights: originalWeights }),
  D: Object.freeze({ id: "D", version: "merge-calf-pace-v1-D", label: "参考尺寸 · 均匀生成", radii: referenceRadii, spawnWeights: uniformWeights }),
});
export const DEFAULT_PROFILE = PROFILES.B;
export function profileId(value: unknown): ProfileId {
  return value === "A" || value === "B" || value === "C" || value === "D" ? value : DEFAULT_PROFILE.id;
}
