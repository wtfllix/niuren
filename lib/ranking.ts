export const rankingTiers = [
  { id: "hang", label: "夯", description: "这还用说？" },
  { id: "top", label: "顶级", description: "相当能打" },
  { id: "excellent", label: "人上人", description: "稳稳在线" },
  { id: "npc", label: "NPC", description: "先放这里" },
  { id: "la", label: "拉完了", description: "仅代表本次主观印象" },
] as const;

export type RankingTierId = (typeof rankingTiers)[number]["id"];
export type RankingZoneId = RankingTierId | "unranked";
export type RankingState = Record<RankingZoneId, string[]>;

const zoneIds: RankingZoneId[] = [...rankingTiers.map((tier) => tier.id), "unranked"];

export function createRankingState(personIds: string[]): RankingState {
  return {
    hang: [],
    top: [],
    excellent: [],
    npc: [],
    la: [],
    unranked: [...personIds],
  };
}

export function normalizeRankingState(value: unknown, personIds: string[]): RankingState {
  const result = createRankingState([]);
  const validIds = new Set(personIds);
  const seen = new Set<string>();
  const source = value && typeof value === "object" ? value as Record<string, unknown> : {};

  zoneIds.forEach((zoneId) => {
    const entries = source[zoneId];
    if (!Array.isArray(entries)) return;
    entries.forEach((entry) => {
      if (typeof entry !== "string" || !validIds.has(entry) || seen.has(entry)) return;
      result[zoneId].push(entry);
      seen.add(entry);
    });
  });

  personIds.forEach((personId) => {
    if (!seen.has(personId)) result.unranked.push(personId);
  });
  return result;
}

export function moveRankingItem(
  state: RankingState,
  personId: string,
  destination: RankingZoneId,
  beforeId?: string,
): RankingState {
  const next = Object.fromEntries(
    zoneIds.map((zoneId) => [zoneId, state[zoneId].filter((id) => id !== personId)]),
  ) as RankingState;
  const destinationItems = next[destination];
  const insertionIndex = beforeId ? destinationItems.indexOf(beforeId) : -1;
  if (insertionIndex >= 0) destinationItems.splice(insertionIndex, 0, personId);
  else destinationItems.push(personId);
  return next;
}

export function formatRankingText(state: RankingState, names: Map<string, string>) {
  return rankingTiers
    .map((tier) => {
      const entries = state[tier.id].map((id) => names.get(id)).filter(Boolean);
      return `${tier.label}：${entries.length ? entries.join("、") : "（空）"}`;
    })
    .join("\n");
}
