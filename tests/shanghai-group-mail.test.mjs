import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import pg from "pg";
import EmbeddedPostgres from "embedded-postgres";
import { createRequire } from "node:module";
import { assertWindow, authorization, buildMailData, sendFailureStatus, selectVariables } from "../scripts/shanghai-group-mail-core.mjs";
import { resolveBracket, SHANGHAI_PLAYOFF_BRACKET } from "../lib/shanghai-playoff-bracket.ts";

const seeds = Object.fromEntries(Array.from({ length: 8 }, (_, index) => [`T${index + 1}`, `team-${index + 1}`]));
const results = Array.from({ length: 4 }, (_, index) => ({ groupId: `g${index}`, undefeatedQualifiedTeamId: "a", secondQualifiedTeamId: "b" }));
const deadline = new Date("2026-10-08T15:59:00Z");
function mail(score, picks = {}) {
  let remaining = score;
  const predictions = results.map((result) => {
    const points = Math.min(3, remaining); remaining -= points;
    const [undefeatedTeamId, qualifiedTeamId] = points === 3 ? ["a", "b"] : points === 2 ? ["b", "a"] : points === 1 ? ["x", "b"] : ["x", "y"];
    return { groupId: result.groupId, undefeatedTeamId, qualifiedTeamId };
  });
  return buildMailData({ name: "<牛&崽>", group_score: score, total_score: score }, predictions, results, seeds, picks, deadline);
}

it("keeps the silver target below 10 and switches to gold at 10 without claiming a grant", () => {
  expect(mail(9).data).toMatchObject({ target_score: "10", progress_percent: "90", coin_target_name: "上海冠军赛银币" });
  expect(mail(10).data).toMatchObject({ target_score: "18", progress_percent: "55", coin_target_name: "上海冠军赛金币" });
  expect(mail(10).data.coin_progress_text).toContain("已达到银币积分门槛");
  expect(mail(0).data).toMatchObject({ progress_percent: "0", progress_remaining_percent: "100" });
});

it("escapes user text, uses Beijing time, and distinguishes complete picks from partial picks", () => {
  const picks = {};
  for (const definition of SHANGHAI_PLAYOFF_BRACKET) {
    const match = resolveBracket({ seeds, picks }).find((item) => item.matchKey === definition.matchKey);
    picks[definition.matchKey] = match.teamA;
  }
  expect(mail(3).data.username).toBe("&lt;牛&amp;崽&gt;");
  expect(mail(3).data.playoff_deadline).toContain("23:59");
  expect(mail(3, picks).playoffState).toBe("complete");
  expect(mail(3, { WB1: "team-1" }).playoffState).toBe("partial");
  expect(mail(3, { ...picks, GF: "invalid-team" }).playoffState).toBe("partial");
});

it("rejects unknown variables and mismatched cached scores", () => {
  expect(() => selectVariables(mail(3).data, ["unknown"])).toThrow();
  expect(() => buildMailData({ group_score: 1, total_score: 1 }, [{ groupId: "g0", undefeatedTeamId: "a", qualifiedTeamId: "b" }], results, seeds, {}, deadline)).toThrow("缓存积分");
});

it("stops at the exact deadline and marks network uncertainty without suggesting a retry", () => {
  const meta = { status: "published", groups: 4, results: 4, knockout_results: 0, configured_status: "open", prediction_open_at: new Date("2026-10-07T00:00:00Z"), prediction_lock_at: deadline, now: deadline };
  expect(() => assertWindow(meta, seeds)).toThrow("截止");
  expect(sendFailureStatus(new Error("timeout"))).toBe("unknown");
  expect(sendFailureStatus({ rejected: true })).toBe("failed");
});

it("matches the official Tencent SDK TC3 signature with test credentials", () => {
  const require = createRequire(import.meta.url);
  const sdk = require("../node_modules/tencentcloud-sdk-nodejs-common/tencentcloud/common/sign.js").default;
  const params = { TemplateID: 62782 };
  const timestamp = 1791360000;
  expect(authorization(JSON.stringify(params), timestamp, "test-id", "test-key")).toBe(sdk.sign3({
    method: "POST", url: "https://ses.tencentcloudapi.com/", payload: params, timestamp, service: "ses",
    secretId: "test-id", secretKey: "test-key", headers: { "Content-Type": "application/json; charset=utf-8" },
  }));
});

describe("persistent mail delivery ledger", () => {
  let postgres, db;
  beforeAll(async () => {
    const socket = createServer();
    await new Promise((resolve, reject) => {
      socket.once("error", reject);
      socket.listen(0, "127.0.0.1", resolve);
    });
    const port = socket.address().port;
    await new Promise((resolve) => socket.close(resolve));
    postgres = new EmbeddedPostgres({ databaseDir: await mkdtemp(join(tmpdir(), "niuren-mail-")), port, user: "postgres", password: "test-only", persistent: false, onLog: () => {}, onError: () => {} });
    await postgres.initialise(); await postgres.start();
    db = new pg.Client({ connectionString: `postgresql://postgres:test-only@127.0.0.1:${port}/postgres` });
    await db.connect();
    await db.query(await readFile("deploy/postgres/032-mail-campaign-deliveries.sql", "utf8"));
  }, 60000);
  afterAll(async () => { await db?.end(); await postgres?.stop(); });

  it("preserves an accepted test receipt when the campaign roster is inserted twice", async () => {
    const insert = `INSERT INTO mail_campaign_deliveries(campaign_key,user_id,recipient_email,template_id,subject,template_data,status,message_id)
      VALUES('test','user','test@example.com',62782,'subject','{}',$1,$2) ON CONFLICT(campaign_key,user_id) DO NOTHING`;
    await db.query(insert, ["accepted", "test-message"]);
    await db.query(insert, ["pending", null]);
    expect((await db.query("SELECT status,message_id FROM mail_campaign_deliveries WHERE campaign_key='test'")).rows).toEqual([{ status: "accepted", message_id: "test-message" }]);
  });

  it("claims a pending mail only once and leaves interrupted sending attempts out of the pending queue", async () => {
    await db.query(`INSERT INTO mail_campaign_deliveries(campaign_key,user_id,recipient_email,template_id,subject,template_data)
      VALUES('claim','user','test@example.com',62782,'subject','{}')`);
    const claim = `UPDATE mail_campaign_deliveries SET status='sending',attempted_at=NOW()
      WHERE campaign_key=$1 AND user_id=(SELECT user_id FROM mail_campaign_deliveries WHERE campaign_key=$1 AND status='pending'
      ORDER BY created_at,user_id LIMIT 1 FOR UPDATE SKIP LOCKED) AND status='pending' RETURNING user_id`;
    expect((await db.query(claim, ["claim"])).rowCount).toBe(1);
    expect((await db.query(claim, ["claim"])).rowCount).toBe(0);
    await db.query("UPDATE mail_campaign_deliveries SET status='unknown' WHERE campaign_key='claim' AND status='sending'");
    expect((await db.query(claim, ["claim"])).rowCount).toBe(0);
  });
});
