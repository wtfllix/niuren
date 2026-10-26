import { describe, expect, it } from "vitest";
import { COMBO_STATS_BINS, ComboCounter } from "@/lib/merge-calf/core/combo";
import { GameSession } from "@/lib/merge-calf/core/session";

function mergeOnce(game: GameSession) {
  const left = game.spawn(1);
  const right = game.spawn(1);
  expect(game.merge(left.id, right.id)).not.toBeNull();
}

describe("real-time combo tracking", () => {
  it("continues through exactly 1500ms and resets after 1501ms", () => {
    const counter = new ComboCounter();
    expect(counter.merge(0).count).toBe(1);
    expect(counter.merge(1_500)).toMatchObject({ count: 2, chainId: 1 });
    expect(counter.merge(3_001)).toMatchObject({ count: 1, chainId: 2 });
    expect(counter.hitCounts()[1]).toBe(2);
    expect(counter.hitCounts()[2]).toBe(1);
  });

  it("advances only on successful merges; drops do not count or refresh the window", () => {
    let now = 0;
    const game = new GameSession("combo-clock", () => {}, undefined, () => now);
    game.play();
    mergeOnce(game);
    expect(game.comboState()).toMatchObject({ count: 1, lastMergeAt: 0 });

    now = 500;
    game.queueDrop(240);
    game.advance();
    expect(game.comboState()).toMatchObject({ count: 1, lastMergeAt: 0 });

    now = 1_500;
    mergeOnce(game);
    expect(game.comboState()).toMatchObject({ count: 2, lastMergeAt: 1_500, chainId: 1 });

    now = 3_001;
    mergeOnce(game);
    expect(game.comboState()).toMatchObject({ count: 1, lastMergeAt: 3_001, chainId: 2 });
  });

  it("records every successful merge in combo-number buckets for later balancing", () => {
    let now = 0;
    const game = new GameSession("combo-stats", () => {}, undefined, () => now);
    game.play();
    for (const time of [0, 500, 1_500, 3_001]) {
      now = time;
      mergeOnce(game);
    }
    const hits = game.summary().comboHits!;
    expect(hits).toHaveLength(COMBO_STATS_BINS);
    expect(hits.slice(0, 5)).toEqual([0, 2, 1, 1, 0]);
    expect(hits.reduce((sum, count) => sum + count, 0)).toBe(4);
  });
});
