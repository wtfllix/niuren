/** A merge must happen within this real-time window to continue the previous chain. */
export const COMBO_WINDOW_MS = 1_500;
/** Counts above this value share the final analytics bucket. */
export const COMBO_STATS_MAX_BIN = 100;
export const COMBO_STATS_BINS = COMBO_STATS_MAX_BIN + 1;

export type ComboState = {
  count: number;
  lastMergeAt: number;
  chainId: number;
};

export class ComboCounter {
  private state: ComboState | null = null;
  private chain = 0;
  private readonly hits = Array.from({ length: COMBO_STATS_BINS }, () => 0);

  /**
   * Only successful merges call this method. hits[k] counts merge events that
   * occurred while the current chain was at k; values above 100 use the last bin.
   */
  merge(nowMs: number): ComboState {
    const previous = this.state;
    const time = Number.isFinite(nowMs) ? Math.max(0, nowMs) : 0;
    const continuous = previous !== null && time >= previous.lastMergeAt && time - previous.lastMergeAt <= COMBO_WINDOW_MS;
    const count = continuous ? previous.count + 1 : 1;
    this.state = {
      count,
      lastMergeAt: time,
      chainId: continuous ? previous.chainId : ++this.chain,
    };
    this.hits[Math.min(count, COMBO_STATS_MAX_BIN)] += 1;
    return { ...this.state };
  }

  hitCounts() {
    return [...this.hits];
  }

  clear() {
    this.state = null;
    this.chain = 0;
    this.hits.fill(0);
  }
}
