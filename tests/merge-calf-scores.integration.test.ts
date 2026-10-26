import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import EmbeddedPostgres from "embedded-postgres";
import type { Pool } from "pg";
import { DEFAULT_PROFILE, PROFILES } from "@/lib/merge-calf/core/profiles";
import type { AccountSession } from "@/lib/account-server";
import type { getMergeCalfLeaderboard, submitMergeCalfScore } from "@/lib/merge-calf/score-server";

import { MERGE_CALF_SCHEMA_QUERY } from "@/lib/merge-calf/schema";
import { COMBO_STATS_BINS } from "@/lib/merge-calf/core/combo";

let legacyPreserved = false;
let postgres: EmbeddedPostgres;
let pool: Pool;
let scores: {
  submitMergeCalfScore: typeof submitMergeCalfScore;
  getMergeCalfLeaderboard: typeof getMergeCalfLeaderboard;
};

async function unusedPort() {
  const server = createServer();
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const port = (server.address() as { port: number }).port;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

function session(userId: string) {
  return { user: { id: userId } } as unknown as AccountSession;
}

import { scoreRun as run, mergesAt } from "./merge-calf-score-fixtures";

async function createUser(index: number, name: string, banned = false) {
  const id = index.toString(16).padStart(64, "a");
  await pool.query("INSERT INTO auth_identity_ids (id) VALUES ($1)", [id]);
  await pool.query(
    `INSERT INTO auth_users (id, name, email, "emailVerified", "interactionHash", banned)
     VALUES ($1, $2, $3, TRUE, $4, $5)`,
    [id, name, `merge-calf-${index}@example.com`, index.toString(16).padStart(64, "b"), banned],
  );
  return id;
}

beforeAll(async () => {
  const port = await unusedPort();
  postgres = new EmbeddedPostgres({
    databaseDir: await mkdtemp(join(tmpdir(), "niuren-merge-calf-")),
    port,
    user: "postgres",
    password: "test-only-password",
    persistent: false,
    onLog: () => {},
    onError: () => {},
  });
  await postgres.initialise();
  await postgres.start();
  vi.stubEnv("AUTH_ENABLED", "true");
  vi.stubEnv("DATABASE_URL", `postgresql://postgres:test-only-password@127.0.0.1:${port}/postgres`);
  vi.stubEnv("BETTER_AUTH_SECRET", "integration-only-secret-for-merge-calf-tests");
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
  const database = await import("@/lib/database");
  pool = database.getDatabasePool()!;
  for (const file of (await readdir("deploy/postgres")).filter((name) => name.endsWith(".sql")).sort()) {
    if (file.startsWith("043-")) {
      const legacy = await createUser(99, "迁移旧成绩");
      await pool.query(`INSERT INTO merge_calf_scores (user_id, score, highest_level, frames, merges, seed, profile, rule_version)
        VALUES ($1, 10, 5, 2400, $2, 'legacy', 'B', $3)`, [legacy, mergesAt(5, 1), DEFAULT_PROFILE.version]);
      const sql = await readFile(join("deploy/postgres", file), "utf8");
      await pool.query(sql);
      await pool.query(sql); // Re-running the upgrade must preserve data.
      legacyPreserved = (await pool.query("SELECT score FROM merge_calf_scores WHERE user_id = $1", [legacy])).rows[0]?.score === 10;
    } else {
      await pool.query(await readFile(join("deploy/postgres", file), "utf8"));
    }
  }
  scores = await import("@/lib/merge-calf/score-server");
}, 180_000);

afterAll(async () => {
  await pool?.end();
  global.niurenDatabasePool = undefined;
  await new Promise((resolve) => setTimeout(resolve, 100));
  await postgres?.stop();
  vi.unstubAllEnvs();
}, 30_000);

beforeEach(async () => {
  await pool.query("TRUNCATE merge_calf_scores, auth_users, auth_identity_ids CASCADE");
});

describe("合成大牛崽排行榜存储", () => {
  it("按最高分排序并返回提交者的名次", async () => {
    const first = await createUser(1, "小牛一号");
    const second = await createUser(2, "小牛二号");
    const top = await scores.submitMergeCalfScore(session(first), run({ merges: mergesAt(5, 1), highestLevel: 5 }));
    const lower = await scores.submitMergeCalfScore(session(second), run({ merges: mergesAt(4, 1), highestLevel: 5 }));

    expect(top).toMatchObject({ rank: 1, total: 1, bestScore: 10, improved: true });
    expect(lower).toMatchObject({ rank: 2, total: 2, bestScore: 6 });

    const board = await scores.getMergeCalfLeaderboard(second);
    expect(board.total).toBe(2);
    expect(board.entries.map((entry) => [entry.rank, entry.name, entry.score, entry.highestLevel])).toEqual([
      [1, "小牛一号", 10, 5],
      [2, "小牛二号", 6, 5],
    ]);
    expect(board.entries[1].viewer).toBe(true);
    expect(board.viewer).toMatchObject({ rank: 2, score: 6, plays: 1 });
  });

  it("低于最佳的成绩只累加局数", async () => {
    const user = await createUser(3, "稳定小牛");
    await scores.submitMergeCalfScore(session(user), run({ merges: mergesAt(5, 1), highestLevel: 5 }));
    const second = await scores.submitMergeCalfScore(session(user), run({ merges: mergesAt(3, 1), highestLevel: 5 }));

    expect(second).toMatchObject({ improved: false, bestScore: 10, plays: 2, rank: 1 });
    const board = await scores.getMergeCalfLeaderboard(user);
    expect(board.entries[0].score).toBe(10);
    expect(board.viewer?.plays).toBe(2);
  });

  it("每次周目提交都保存连击分布，公开响应不泄露分析字段", async () => {
    const user = await createUser(18, "连击统计小牛");
    const comboHits = Array.from({ length: COMBO_STATS_BINS }, () => 0);
    comboHits[1] = 1;
    const payload = run({ merges: mergesAt(5, 1), comboHits });
    const result = await scores.submitMergeCalfScore(session(user), payload);
    expect(result).not.toHaveProperty("analytics");
    const stored = await pool.query<{ combo_hits: number[]; score: number }>(
      `SELECT (result->'analytics'->'comboHits')::jsonb AS combo_hits,
              (result->'analytics'->>'score')::integer AS score
       FROM merge_calf_score_submissions WHERE user_id = $1 AND run_id = $2`,
      [user, payload.runId],
    );
    expect(stored.rows[0]).toMatchObject({ combo_hits: comboHits, score: 10 });
  });

  it("刷新最佳后保留新高分", async () => {
    const user = await createUser(4, "进步小牛");
    await scores.submitMergeCalfScore(session(user), run({ merges: mergesAt(3, 1), highestLevel: 5 }));
    const improved = await scores.submitMergeCalfScore(session(user), run({ merges: mergesAt(5, 1), highestLevel: 5 }));

    expect(improved).toMatchObject({ improved: true, bestScore: 10 });
    const board = await scores.getMergeCalfLeaderboard(user);
    expect(board.entries[0].score).toBe(10);
  });

  it("同分时更早达到最佳的人排在前面", async () => {
    const early = await createUser(5, "早到小牛");
    const late = await createUser(6, "晚到小牛");
    await scores.submitMergeCalfScore(session(early), run({ merges: mergesAt(5, 1), highestLevel: 5 }));
    await scores.submitMergeCalfScore(session(late), run({ merges: mergesAt(5, 1), highestLevel: 5 }));
    await pool.query("UPDATE merge_calf_scores SET updated_at = NOW() - INTERVAL '1 hour' WHERE user_id = $1", [early]);

    const board = await scores.getMergeCalfLeaderboard(late);
    expect(board.entries.map((entry) => entry.name)).toEqual(["早到小牛", "晚到小牛"]);
    expect(board.viewer?.rank).toBe(2);
  });

  it("封禁账号不进入榜单", async () => {
    const active = await createUser(7, "正常小牛");
    const banned = await createUser(8, "违规小牛", true);
    await scores.submitMergeCalfScore(session(active), run({ merges: mergesAt(3, 1), highestLevel: 5 }));
    await scores.submitMergeCalfScore(session(banned), run({ merges: mergesAt(5, 1), highestLevel: 5 }));

    const board = await scores.getMergeCalfLeaderboard(banned);
    expect(board.entries.map((entry) => entry.name)).toEqual(["正常小牛"]);
    expect(board.total).toBe(1);
    expect(board.viewer).toBeNull();
  });

  it("其他规则组的成绩不进入默认榜单", async () => {
    const user = await createUser(9, "实验小牛");
    const profile = PROFILES.C;
    await scores.submitMergeCalfScore(session(user), run({ profile: profile.id, ruleVersion: profile.version, merges: mergesAt(5, 1), highestLevel: 5 }));

    const board = await scores.getMergeCalfLeaderboard();
    expect(board.entries).toEqual([]);
    expect(board.total).toBe(0);
  });

  it("未上榜账号只返回空的最佳记录", async () => {
    const user = await createUser(10, "新来的小牛");
    const board = await scores.getMergeCalfLeaderboard(user);
    expect(board).toEqual({ entries: [], viewer: null, total: 0 });
  });
  it("升级已有042数据且重复迁移不丢失最佳", () => {
    expect(legacyPreserved).toBe(true);
  });

  it("结构检查核验实际主键和索引，拒绝同名错误索引", async () => {
    expect((await pool.query(MERGE_CALF_SCHEMA_QUERY)).rows[0].ready).toBe("true");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("DROP INDEX merge_calf_scores_board_idx");
      await client.query("CREATE INDEX merge_calf_scores_board_idx ON merge_calf_scores (score)");
      expect((await client.query(MERGE_CALF_SCHEMA_QUERY)).rows[0].ready).toBe("false");
    } finally { await client.query("ROLLBACK"); client.release(); }
  });

  it("实验组更高分不会覆盖正式组，正式组可继续刷新", async () => {
    const user = await createUser(11, "跨组小牛");
    await scores.submitMergeCalfScore(session(user), run());
    await scores.submitMergeCalfScore(session(user), run({ profile: "C", ruleVersion: PROFILES.C.version, merges: mergesAt(5, 3) }));
    expect((await scores.getMergeCalfLeaderboard(user)).viewer).toMatchObject({ score: 10, plays: 1 });
    await scores.submitMergeCalfScore(session(user), run({ merges: mergesAt(5, 2) }));
    expect((await scores.getMergeCalfLeaderboard(user)).viewer).toMatchObject({ score: 20, plays: 2 });
  });

  it("旧版本即使同为B组也不参与当前榜", async () => {
    const user = await createUser(12, "旧版本小牛");
    await scores.submitMergeCalfScore(session(user), run());
    await pool.query("UPDATE merge_calf_scores SET rule_version = 'old-B' WHERE user_id = $1", [user]);
    expect((await scores.getMergeCalfLeaderboard(user)).viewer).toBeNull();
    await scores.submitMergeCalfScore(session(user), run({ merges: mergesAt(3, 1) }));
    expect((await scores.getMergeCalfLeaderboard(user)).viewer).toMatchObject({ score: 3, plays: 1 });
  });

  it("并发重试同一局仅计一次，返回同一提交结果", async () => {
    const user = await createUser(13, "重试小牛");
    const payload = run();
    const results = await Promise.all(Array.from({ length: 5 }, () => scores.submitMergeCalfScore(session(user), payload)));
    for (const value of results) expect(value).toEqual(results[0]);
    expect((await scores.getMergeCalfLeaderboard(user)).viewer).toMatchObject({ score: 10, plays: 1 });
    await expect(scores.submitMergeCalfScore(session(user), { ...payload, frames: payload.frames + 1 })).rejects.toMatchObject({ status: 409 });
  });

  it("并发不同对局保留最高分并完整累加局数", async () => {
    const user = await createUser(14, "并发小牛");
    await Promise.all([1, 3, 2].map((count) => scores.submitMergeCalfScore(session(user), run({ merges: mergesAt(5, count) }))));
    expect((await scores.getMergeCalfLeaderboard(user)).viewer).toMatchObject({ score: 30, plays: 3 });
  });

  it("数据库限流覆盖多个进程，同局重试可复用已有结果", async () => {
    const user = await createUser(15, "限流小牛");
    const first = run();
    await scores.submitMergeCalfScore(session(user), first);
    for (let i = 1; i < 10; i++) await scores.submitMergeCalfScore(session(user), run());
    await expect(scores.submitMergeCalfScore(session(user), run())).rejects.toMatchObject({ status: 429 });
    expect(await scores.submitMergeCalfScore(session(user), first)).toMatchObject({ plays: 1 });
    expect((await scores.getMergeCalfLeaderboard(user)).viewer?.plays).toBe(10);
  });

  it("微秒同分排序在提交响应与读取结果中一致", async () => {
    const early = await createUser(16, "微秒早到");
    const late = await createUser(17, "微秒晚到");
    await scores.submitMergeCalfScore(session(early), run());
    await scores.submitMergeCalfScore(session(late), run());
    await pool.query("UPDATE merge_calf_scores SET updated_at = '2026-10-26 00:00:00.000100+00' WHERE user_id = $1", [early]);
    await pool.query("UPDATE merge_calf_scores SET updated_at = '2026-10-26 00:00:00.000200+00' WHERE user_id = $1", [late]);
    expect(await scores.submitMergeCalfScore(session(late), run({ merges: mergesAt(3, 1) }))).toMatchObject({ rank: 2 });
    expect((await scores.getMergeCalfLeaderboard(late)).viewer?.rank).toBe(2);
  });

});
