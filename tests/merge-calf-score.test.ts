import { describe, expect, it } from "vitest";
import { GameSession } from "@/lib/merge-calf/core/session";
import {
  MERGE_CALF_MERGE_SLOTS,
  validateMergeCalfRun,
} from "@/lib/merge-calf/core/score";
import { COMBO_STATS_BINS } from "@/lib/merge-calf/core/combo";

import { scoreRun as run, mergesAt } from "./merge-calf-score-fixtures";
import { MERGE_CALF_MAX_FRAMES } from "@/lib/merge-calf/core/score";

describe("合成大牛崽成绩校验", () => {
  it("接受与种子生成、合成账本自洽的成绩", () => {
    expect(validateMergeCalfRun(run({ merges: mergesAt(3, 2) }))).toEqual({ ok: true });
  });
  it("拒绝篡改总分", () => {
    expect(validateMergeCalfRun(run({ score: 999 }))).toMatchObject({ ok: false, field: "score" });
  });
  it("六分钟以上仍能上传，六小时以上拒绝", () => {
    expect(validateMergeCalfRun(run({ frames: 21601 }))).toEqual({ ok: true });
    expect(validateMergeCalfRun(run({ frames: MERGE_CALF_MAX_FRAMES }))).toEqual({ ok: true });
    expect(validateMergeCalfRun(run({ frames: MERGE_CALF_MAX_FRAMES + 1 }))).toMatchObject({ ok: false, field: "frames" });
  });
  it("拒绝超出对局时长的合成或投放次数", () => {
    expect(validateMergeCalfRun(run({ merges: mergesAt(3, 3), frames: 24 }))).toMatchObject({ ok: false, field: "merges" });
    expect(validateMergeCalfRun(run({ frames: 24 }))).toMatchObject({ ok: false, field: "drops" });
  });
  it("拒绝未生成的高级牛崽以及负库存", () => {
    expect(validateMergeCalfRun(run({ merges: mergesAt(11, 1), highestLevel: 11 }))).toMatchObject({ ok: false, field: "merges" });
    expect(validateMergeCalfRun(run({ merges: mergesAt(2, 80) }))).toMatchObject({ ok: false, field: "merges" });
  });
  it("拒绝最高等级、合成等级与生成记录不符", () => {
    expect(validateMergeCalfRun(run({ merges: mergesAt(1, 1) }))).toMatchObject({ ok: false, field: "merges" });
    expect(validateMergeCalfRun(run({ highestLevel: 4 }))).toMatchObject({ ok: false });
    expect(validateMergeCalfRun(run({ merges: mergesAt(2, 1), highestLevel: 6 }))).toMatchObject({ ok: false, field: "highestLevel" });
  });
  it("清除必须有机会、库存和逐级收益", () => {
    const cleared = mergesAt(1, 2);
    expect(validateMergeCalfRun(run({ cleared, clearGain: 2, clearUses: 1 }))).toEqual({ ok: true });
    expect(validateMergeCalfRun(run({ cleared, clearGain: 2 }))).toMatchObject({ ok: false, field: "clearGain" });
    expect(validateMergeCalfRun(run({ cleared, clearGain: 3, clearUses: 1 }))).toMatchObject({ ok: false, field: "clearGain" });
    expect(validateMergeCalfRun(run({ clearUses: 2 }))).toMatchObject({ ok: false, field: "clearUses" });
  });
  it("拒绝零合成、最高一级、虚构清除九千分", () => {
    expect(validateMergeCalfRun(run({ merges: mergesAt(0, 0), score: 9000, highestLevel: 1, clearGain: 9000, frames: 21600 }))).toMatchObject({ ok: false });
  });
  it("只接受连续购买总价", () => {
    expect(validateMergeCalfRun(run({ spent: 60, score: 1 }))).toMatchObject({ ok: false, field: "spent" });
  });
  it("购买后的清除收益及消费可重建总分", () => {
    expect(validateMergeCalfRun(run({ merges: mergesAt(5, 8), spent: 50, clearUses: 2, cleared: mergesAt(1, 3), clearGain: 3 }))).toEqual({ ok: true });
    expect(validateMergeCalfRun(run({ merges: mergesAt(5, 8), spent: 50 }))).toMatchObject({ ok: false, field: "clearUses" });
  });
  it("规则版本、对局编号、数组及零分必须合法", () => {
    expect(validateMergeCalfRun(run({ profile: "C" }))).toMatchObject({ ok: false, field: "ruleVersion" });
    expect(validateMergeCalfRun(run({ runId: "bad" }))).toMatchObject({ ok: false, field: "runId" });
    expect(validateMergeCalfRun(run({ score: 0, merges: mergesAt(0, 0) }))).toMatchObject({ ok: false, field: "score" });
    expect(validateMergeCalfRun(run({ merges: [0, 0, 1] }))).toMatchObject({ ok: false, field: "merges" });
  });
  it("连击分桶必须覆盖且只覆盖实际成功合成", () => {
    const valid = Array.from({ length: COMBO_STATS_BINS }, () => 0);
    valid[1] = 1;
    expect(validateMergeCalfRun(run({ comboHits: valid }))).toEqual({ ok: true });
    const invalid = [...valid];
    invalid[1] = 2;
    expect(validateMergeCalfRun(run({ comboHits: invalid }))).toMatchObject({ ok: false, field: "comboHits" });
  });
});

describe("对局账本", () => {
  it("从空局开始只记录基础状态", () => {
    const session = new GameSession("ledger-seed");
    expect(session.summary()).toMatchObject({ score: 0, highestLevel: 1, frames: 0, clearGain: 0, spent: 0, seed: "ledger-seed" });
    expect(session.summary().merges).toHaveLength(MERGE_CALF_MERGE_SLOTS);
  });

  it("合成计入分数、等级与合成账本", () => {
    const session = new GameSession("ledger-seed");
    session.play();
    const left = session.spawn(2);
    const right = session.spawn(2);
    const merged = session.merge(left.id, right.id);
    expect(merged?.level).toBe(3);
    expect(session.summary()).toMatchObject({ score: 3, highestLevel: 3, merges: expect.arrayContaining([0, 0, 0, 1]) });
    expect(session.summary().merges[3]).toBe(1);
  });

  it("购买清除扣除分数并记录消耗", () => {
    const session = new GameSession("ledger-seed");
    session.play();
    const left = session.spawn(10);
    const right = session.spawn(10);
    session.merge(left.id, right.id);
    expect(session.summary().score).toBe(55);
    // Spend the free clear first so a purchase becomes available.
    session.toggleBomb();
    session.queueDrop(240);
    session.advance();
    session.explodeBomb([]);
    expect(session.buyClear()).toBe(true);
    expect(session.summary()).toMatchObject({ spent: 50 });
    expect(session.summary().score).toBe(5);
  });

  it("清除收益计入清除账本", () => {
    const session = new GameSession("ledger-seed");
    session.play();
    const one = session.spawn(3);
    const two = session.spawn(4);
    session.toggleBomb();
    session.queueDrop(240);
    session.advance();
    session.explodeBomb([one.id, two.id]);
    expect(session.summary()).toMatchObject({ clearGain: 7, score: 7 });
  });

  it("自然投放生成的账本可以通过校验，并且同种子重玩有独立编号", () => {
    const session = new GameSession("ledger-seed");
    session.play();
    for (let i = 0; i < 100; i++) {
      session.queueDrop(240);
      for (let f = 0; f < 24; f++) session.advance();
    }
    const first = [...session.pieces.values()].find((a) => [...session.pieces.values()].some((b) => a.id !== b.id && a.level === b.level))!;
    const second = [...session.pieces.values()].find((p) => p.id !== first.id && p.level === first.level)!;
    session.merge(first.id, second.id);
    session.toggleBomb(); session.queueDrop(240); session.advance();
    session.explodeBomb([...session.pieces.keys()].slice(0, 2));
    session.pause();
    expect(validateMergeCalfRun(session.summary())).toEqual({ ok: true });
    expect(session.summary().runId).toBe(session.summary().runId);
    expect(new GameSession("ledger-seed").summary().runId).not.toBe(session.summary().runId);
  });
});
