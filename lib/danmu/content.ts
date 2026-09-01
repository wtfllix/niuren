type RankedMessage = {
  rank: number;
  content: string;
  messageCount: number;
  share: number;
};

export function isLowSignalDanmu(content: string) {
  const compact = content.normalize("NFC").trim().replace(/\s+/gu, "");
  if (!compact) return true;
  if (/^[\p{P}\p{S}]+$/u.test(compact)) return true;

  const wordsOnly = compact.replace(/[\p{P}\p{S}\p{Z}]/gu, "");
  if (/^[哈呵嘿嘻]+$/u.test(wordsOnly)) return true;
  if (/^h+$/iu.test(wordsOnly) || /^(?:ha)+$/iu.test(wordsOnly)) return true;

  return false;
}

export function createMeaningfulRanking(items: RankedMessage[], limit: number) {
  return items
    .filter((item) => !isLowSignalDanmu(item.content))
    .slice(0, limit)
    .map((item, index) => ({ ...item, rank: index + 1 }));
}
