export const SHANGHAI_PLAYOFF_SEED_KEYS = ["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8"] as const;
export const SHANGHAI_PLAYOFF_MATCH_KEYS = [
  "WB1", "WB2", "WB3", "WB4", "LB1", "LB2", "WB5", "WB6",
  "LB3", "LB4", "WB7", "LB5", "LB6", "GF",
] as const;

export type PlayoffSeedKey = typeof SHANGHAI_PLAYOFF_SEED_KEYS[number];
export type PlayoffMatchKey = typeof SHANGHAI_PLAYOFF_MATCH_KEYS[number];
export type PlayoffSeeds = Partial<Record<PlayoffSeedKey, string>>;
export type PlayoffPicks = Partial<Record<PlayoffMatchKey, string>>;

export type BracketSource =
  | { type: "seed"; seed: PlayoffSeedKey }
  | { type: "winner"; matchKey: PlayoffMatchKey }
  | { type: "loser"; matchKey: PlayoffMatchKey };

export type PlayoffMatchDefinition = {
  matchKey: PlayoffMatchKey;
  label: string;
  section: "winner" | "loser" | "final";
  round: number;
  sourceA: BracketSource;
  sourceB: BracketSource;
};

const seed = (value: PlayoffSeedKey): BracketSource => ({ type: "seed", seed: value });
const winner = (matchKey: PlayoffMatchKey): BracketSource => ({ type: "winner", matchKey });
const loser = (matchKey: PlayoffMatchKey): BracketSource => ({ type: "loser", matchKey });

// Topological order is intentional: every source is resolved before its consumer.
export const SHANGHAI_PLAYOFF_BRACKET: readonly PlayoffMatchDefinition[] = [
  { matchKey: "WB1", label: "胜者组第一轮 · 1", section: "winner", round: 1, sourceA: seed("T1"), sourceB: seed("T2") },
  { matchKey: "WB2", label: "胜者组第一轮 · 2", section: "winner", round: 1, sourceA: seed("T3"), sourceB: seed("T4") },
  { matchKey: "WB3", label: "胜者组第一轮 · 3", section: "winner", round: 1, sourceA: seed("T5"), sourceB: seed("T6") },
  { matchKey: "WB4", label: "胜者组第一轮 · 4", section: "winner", round: 1, sourceA: seed("T7"), sourceB: seed("T8") },
  { matchKey: "LB1", label: "败者组第一轮 · 1", section: "loser", round: 1, sourceA: loser("WB1"), sourceB: loser("WB2") },
  { matchKey: "LB2", label: "败者组第一轮 · 2", section: "loser", round: 1, sourceA: loser("WB3"), sourceB: loser("WB4") },
  { matchKey: "WB5", label: "胜者组半决赛 · 1", section: "winner", round: 2, sourceA: winner("WB1"), sourceB: winner("WB2") },
  { matchKey: "WB6", label: "胜者组半决赛 · 2", section: "winner", round: 2, sourceA: winner("WB3"), sourceB: winner("WB4") },
  { matchKey: "LB3", label: "败者组第二轮 · 1", section: "loser", round: 2, sourceA: winner("LB1"), sourceB: loser("WB6") },
  { matchKey: "LB4", label: "败者组第二轮 · 2", section: "loser", round: 2, sourceA: winner("LB2"), sourceB: loser("WB5") },
  { matchKey: "WB7", label: "胜者组决赛", section: "winner", round: 3, sourceA: winner("WB5"), sourceB: winner("WB6") },
  { matchKey: "LB5", label: "败者组第三轮", section: "loser", round: 3, sourceA: winner("LB3"), sourceB: winner("LB4") },
  { matchKey: "LB6", label: "败者组决赛", section: "loser", round: 4, sourceA: winner("LB5"), sourceB: loser("WB7") },
  { matchKey: "GF", label: "总决赛", section: "final", round: 5, sourceA: winner("WB7"), sourceB: winner("LB6") },
] as const;

export function getDirectConsumers(matchKey: PlayoffMatchKey): PlayoffMatchKey[] {
  const consumers = new Set<PlayoffMatchKey>();
  for (const sourceType of ["winner", "loser"] as const) {
    for (const definition of SHANGHAI_PLAYOFF_BRACKET) {
      if ([definition.sourceA, definition.sourceB].some((source) => source.type === sourceType && source.matchKey === matchKey)) {
        consumers.add(definition.matchKey);
      }
    }
  }
  return [...consumers];
}

export function getDescendantMatches(matchKey: PlayoffMatchKey): PlayoffMatchKey[] {
  const descendants = new Set<PlayoffMatchKey>();
  const pending = [...getDirectConsumers(matchKey)];
  while (pending.length) {
    const candidate = pending.shift()!;
    if (descendants.has(candidate)) continue;
    descendants.add(candidate);
    pending.push(...getDirectConsumers(candidate));
  }
  return [...descendants];
}

export type ResolvedPlayoffMatch = {
  matchKey: PlayoffMatchKey;
  teamA: string | null;
  teamB: string | null;
  winner: string | null;
};

export class PlayoffBracketValidationError extends Error {
  constructor(message: string, public code: "INCOMPLETE_SEEDS" | "INCOMPLETE_BRACKET" | "UNRESOLVED_MATCH" | "INVALID_WINNER") {
    super(message);
  }
}

function loserOf(match: ResolvedPlayoffMatch | undefined) {
  if (!match?.teamA || !match.teamB || !match.winner) return null;
  if (match.winner === match.teamA) return match.teamB;
  if (match.winner === match.teamB) return match.teamA;
  return null;
}

export function resolveBracket({ seeds, picks }: { seeds: PlayoffSeeds; picks: PlayoffPicks }): ResolvedPlayoffMatch[] {
  const resolved = new Map<PlayoffMatchKey, ResolvedPlayoffMatch>();
  const sourceTeam = (source: BracketSource): string | null => {
    if (source.type === "seed") return seeds[source.seed] ?? null;
    const upstream = resolved.get(source.matchKey);
    return source.type === "winner" ? upstream?.winner ?? null : loserOf(upstream);
  };

  for (const definition of SHANGHAI_PLAYOFF_BRACKET) {
    const teamA = sourceTeam(definition.sourceA);
    const teamB = sourceTeam(definition.sourceB);
    const selected = picks[definition.matchKey] ?? null;
    const validWinner = teamA && teamB && (selected === teamA || selected === teamB) ? selected : null;
    resolved.set(definition.matchKey, { matchKey: definition.matchKey, teamA, teamB, winner: validWinner });
  }
  return SHANGHAI_PLAYOFF_BRACKET.map((definition) => resolved.get(definition.matchKey)!);
}

export function sanitizeBracketPicks({ seeds, picks }: { seeds: PlayoffSeeds; picks: PlayoffPicks }): PlayoffPicks {
  const resolved = resolveBracket({ seeds, picks });
  return Object.fromEntries(resolved.filter((match) => match.winner).map((match) => [match.matchKey, match.winner!])) as PlayoffPicks;
}

function validateSeeds(seeds: PlayoffSeeds) {
  const values = SHANGHAI_PLAYOFF_SEED_KEYS.map((key) => seeds[key]).filter((value): value is string => Boolean(value));
  if (values.length !== 8 || new Set(values).size !== 8) {
    throw new PlayoffBracketValidationError("八强首轮对阵尚未完整配置。", "INCOMPLETE_SEEDS");
  }
}

export function validateCompleteBracket({ seeds, picks }: { seeds: PlayoffSeeds; picks: PlayoffPicks }) {
  validateSeeds(seeds);
  const resolved = resolveBracket({ seeds, picks });
  for (const match of resolved) {
    const selected = picks[match.matchKey];
    if (!selected) throw new PlayoffBracketValidationError(`${match.matchKey} 尚未选择胜者。`, "INCOMPLETE_BRACKET");
    if (!match.teamA || !match.teamB) throw new PlayoffBracketValidationError(`${match.matchKey} 的双方尚未产生。`, "UNRESOLVED_MATCH");
    if (selected !== match.teamA && selected !== match.teamB) {
      throw new PlayoffBracketValidationError(`${match.matchKey} 的胜者不属于本场双方。`, "INVALID_WINNER");
    }
  }
  return resolved;
}

export function validatePartialResults({ seeds, results }: { seeds: PlayoffSeeds; results: PlayoffPicks }) {
  validateSeeds(seeds);
  const resolved = resolveBracket({ seeds, picks: results });
  for (const match of resolved) {
    const selected = results[match.matchKey];
    if (!selected) continue;
    if (!match.teamA || !match.teamB) throw new PlayoffBracketValidationError(`${match.matchKey} 的实际双方尚未产生。`, "UNRESOLVED_MATCH");
    if (selected !== match.teamA && selected !== match.teamB) {
      throw new PlayoffBracketValidationError(`${match.matchKey} 的实际胜者不属于本场双方。`, "INVALID_WINNER");
    }
  }
  return resolved;
}

function completeUnique(values: Array<string | null>, expected: number) {
  if (values.some((value) => !value)) return [];
  const unique = [...new Set(values as string[])];
  return unique.length === expected ? unique : [];
}

export function deriveScoringSets(resolved: ResolvedPlayoffMatch[]) {
  const byKey = new Map(resolved.map((match) => [match.matchKey, match]));
  // At this exact point WB7 and LB5 have their participants: these are the last
  // four teams not yet eliminated in a standard eight-team double-elimination bracket.
  const wbFinal = byKey.get("WB7");
  const lbRoundThree = byKey.get("LB5");
  const grandFinal = byKey.get("GF");
  return {
    finalFour: completeUnique([wbFinal?.teamA ?? null, wbFinal?.teamB ?? null, lbRoundThree?.teamA ?? null, lbRoundThree?.teamB ?? null], 4),
    grandFinalists: completeUnique([grandFinal?.teamA ?? null, grandFinal?.teamB ?? null], 2),
    champion: grandFinal?.winner ? [grandFinal.winner] : [],
  };
}

export function isPlayoffMatchKey(value: string): value is PlayoffMatchKey {
  return (SHANGHAI_PLAYOFF_MATCH_KEYS as readonly string[]).includes(value);
}
