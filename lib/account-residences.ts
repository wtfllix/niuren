export const NIU_RESIDENCES = [
  "海洋公园",
  "三哥田螺",
  "杭州出租屋",
  "海底捞",
  "芜湖团播基地",
  "丫海悬城",
] as const;

export type NiuResidence = (typeof NIU_RESIDENCES)[number];

export function randomNiuResidence(current?: string): NiuResidence {
  const candidates = current ? NIU_RESIDENCES.filter((residence) => residence !== current) : NIU_RESIDENCES;
  return candidates[Math.floor(Math.random() * candidates.length)] ?? NIU_RESIDENCES[0];
}
