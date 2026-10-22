export const NIU_RESIDENCES = [
  "海洋公园",
  "三哥田螺",
  "杭州出租屋",
  "海底捞",
  "芜湖团播基地",
  "丫海悬城",
  "童话小镇",
] as const;

export type NiuResidence = (typeof NIU_RESIDENCES)[number];

export function randomNiuResidence(current?: string): NiuResidence {
  const candidates = current ? NIU_RESIDENCES.filter((residence) => residence !== current) : NIU_RESIDENCES;
  return candidates[Math.floor(Math.random() * candidates.length)] ?? NIU_RESIDENCES[0];
}

export function isNiuResidence(value: string): value is NiuResidence {
  return (NIU_RESIDENCES as readonly string[]).includes(value);
}

// Snapshot of the province/city a user picked on the Niuzai map, formatted for the permit.
export function mapResidenceAddress(province?: string | null, city?: string | null): string | null {
  if (!province) return null;
  if (province === "海外") return "海外";
  if (!city || city === province) return province;
  if (province.endsWith("特别行政区")) return city;
  return `${province}${city}`;
}

export function isValidNiuAddress(value: string, province?: string | null, city?: string | null) {
  return isNiuResidence(value) || (Boolean(province) && value === mapResidenceAddress(province, city));
}
