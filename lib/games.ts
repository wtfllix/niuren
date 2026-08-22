export type TournamentMatch = {
  leftId: string;
  rightId: string;
  winnerId: string;
};

export type TournamentRound = {
  matches: TournamentMatch[];
  byeIds: string[];
};

function seedNumber(seed: string) {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function randomGenerator(seed: string) {
  let value = seedNumber(seed) || 1;
  return () => {
    value += 0x6d2b79f5;
    let result = value;
    result = Math.imul(result ^ (result >>> 15), result | 1);
    result ^= result + Math.imul(result ^ (result >>> 7), result | 61);
    return ((result ^ (result >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(values: readonly T[], seed: string) {
  const shuffled = [...values];
  const random = randomGenerator(seed);
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[target]] = [shuffled[target], shuffled[index]];
  }
  return shuffled;
}

export function blindContestants(personIds: readonly string[], seed: string) {
  return seededShuffle(personIds, seed).slice(0, Math.min(5, personIds.length));
}

export function bracketContestants(personIds: readonly string[], seed: string) {
  return seededShuffle(personIds, seed).slice(0, Math.min(8, personIds.length));
}

export function newGameSeed() {
  if (typeof crypto !== "undefined" && "getRandomValues" in crypto) {
    const values = new Uint32Array(2);
    crypto.getRandomValues(values);
    return `${values[0].toString(36)}${values[1].toString(36)}`;
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function roundLabel(roundIndex: number, participantCount: number) {
  if (participantCount <= 2) return "决赛";
  if (participantCount <= 4) return "半决赛";
  if (participantCount <= 8) return "八强赛";
  return `第 ${roundIndex + 1} 轮`;
}
