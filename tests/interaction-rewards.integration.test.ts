import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { randomUUID } from "node:crypto";
import EmbeddedPostgres from "embedded-postgres";
import { Client, type Pool } from "pg";
import { NextRequest } from "next/server";
import { saveEventRating } from "@/lib/event-rating-server";
import { submitEventComment } from "@/lib/event-comment-server";
import { submitNiurenNote, getNiurenNotes, reviewNiurenNote, setNiurenNoteLike } from "@/lib/niuren-note-server";
import { checkInUser } from "@/lib/account-checkin-server";
import { awardInteractionPoints, lockRewardWallet } from "@/lib/interaction-reward-server";
import { CompanionRepository } from "@/lib/companion/repository";
import { accountInteractionHash } from "@/lib/auth";
import { requireAccount, mergeAnonymousData } from "@/lib/account-server";
import { createOrRotateLiveCheckinToken, revokeLiveCheckinToken } from "@/lib/account-live-checkin-token-server";
import { interactionRewardRule } from "@/lib/interaction-rewards";

const mail = vi.hoisted(() => new Map<string, string>());
vi.mock("@/lib/auth-mail", () => ({ sendLoginCode: async (email: string, otp: string) => { mail.set(email, otp); } }));
let postgres: EmbeddedPostgres;
let pool: Pool;
const origin = "http://localhost:3000";
let accountNumber = 0;

beforeAll(async () => {
  const socket = createServer();
  await new Promise<void>((resolve, reject) => { socket.once("error", reject); socket.listen(0, "127.0.0.1", resolve); });
  const port = (socket.address() as { port: number }).port;
  await new Promise<void>(resolve => socket.close(() => resolve()));
  postgres = new EmbeddedPostgres({ databaseDir: await mkdtemp(join(tmpdir(), "niuren-rewards-")), port,
    user: "postgres", password: "test-only-password", persistent: false, onLog: () => {}, onError: () => {} });
  await postgres.initialise();
  await postgres.start();
  vi.stubEnv("AUTH_ENABLED", "true");
  vi.stubEnv("RATINGS_ENABLED", "true");
  vi.stubEnv("COMMENTS_ENABLED", "true");
  vi.stubEnv("NIUREN_NOTES_ENABLED", "true");
  vi.stubEnv("DATABASE_URL", `postgresql://postgres:test-only-password@127.0.0.1:${port}/postgres`);
  vi.stubEnv("DATABASE_SSL", "false");
  vi.stubEnv("BETTER_AUTH_SECRET", "integration-only-rewards-secret-2026");
  vi.stubEnv("BETTER_AUTH_URL", origin);
  vi.stubEnv("RATING_COOKIE_SECRET", "integration-only-rewards-device-secret-2026");
  pool = (await import("@/lib/database")).getDatabasePool()!;
  for (const file of (await readdir("deploy/postgres")).filter(file => file.endsWith(".sql")).sort()) {
    await pool.query(await readFile(join("deploy/postgres", file), "utf8"));
  }
  await pool.query((await readFile("scripts/sql/interaction-points/00-structure.sql", "utf8")).replace(/^\\set.*$/gm, ""));
}, 60_000);
beforeEach(async () => {
  mail.clear();
  global.niurenRatingRateLimits?.clear();
  await pool.query("TRUNCATE auth_identity_ids,interaction_identities,auth_audit_events,auth_request_limits,auth_rate_limits,auth_verifications,event_ratings,event_rating_aggregates,event_comments,niuren_notes,companion_reward_ops.submission_evidence,companion_reward_ops.backfill_runs RESTART IDENTITY CASCADE");
});
afterAll(async () => {
  vi.restoreAllMocks();
  let drain: Client | undefined;
  try {
    if (pool) {
      drain = new Client({ connectionString: pool.options.connectionString });
      await drain.connect();
      await pool.end();
      for (let attempt = 0; attempt < 100; attempt++) {
        const remaining = (await drain.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND backend_type='client backend' AND pid<>pg_backend_pid()")).rows[0].n;
        if (!remaining) break;
        await new Promise(resolve => setTimeout(resolve, 10));
      }
    }
  } finally { global.niurenDatabasePool = undefined; await drain?.end(); await postgres?.stop(); vi.unstubAllEnvs(); }
}, 30_000);

function request(path: string, body?: object, cookie = "", method = body ? "POST" : "GET") {
  return new NextRequest(origin + path, { method, headers: { origin, cookie, "content-type": "application/json", "x-real-ip": "127.0.0.1" },
    ...(body ? { body: JSON.stringify(body) } : {}) });
}
async function login() {
  const route = await import("@/app/api/auth/[...all]/route");
  const email = `rewards-${++accountNumber}@example.com`;
  const jar = new Map<string, string>();
  for (const [path, body] of [
    ["email-otp/send-verification-otp", { email, type: "sign-in" }],
    ["sign-in/email-otp", { email, get otp() { return mail.get(email); } }],
  ] as const) {
    const response = await route.POST(request(`/api/auth/${path}`, body, [...jar.values()].join("; ")), { params: Promise.resolve({ all: path.split("/") }) });
    expect(response.status, await response.clone().text()).toBe(200);
    for (const cookie of response.headers.getSetCookie()) { const entry = cookie.split(";")[0]; jar.set(entry.split("=")[0], entry); }
  }
  const cookie = [...jar.values()].join("; ");
  const session = await requireAccount(new Headers({ cookie }));
  return { cookie, session, hash: accountInteractionHash(session.user.id) };
}
const stats = async () => (await pool.query("SELECT * FROM user_companion_stats")).rows[0];
const ledger = async () => (await pool.query("SELECT * FROM companion_points_ledger ORDER BY id")).rows;

/** Runs psql-compatible SQL bodies against the disposable DB, not the local/production DB. */
async function ops(file: string, params: Record<string, string>) {
  let sql = (await readFile(`scripts/sql/interaction-points/${file}`, "utf8")).replace(/^\\set.*$/gm, "");
  sql = sql.replace(/:'([a-z_]+)'/g, (_, key: string) => {
    if (!(key in params)) throw new Error(`Missing test parameter ${key}`);
    return `'${params[key].replaceAll("'", "''")}'`;
  });
  const client = await pool.connect();
  try { return await client.query(sql); }
  catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}
async function evidence(hash: string, userId: string, event: string) {
  await pool.query(`INSERT INTO companion_reward_ops.submission_evidence
    (source_table,record_key,row_fingerprint,decision,submission_origin,confirmed_user_id,proven_event_id,submitted_at,valid_submission,evidence_ref,review_note,reviewed_by)
    SELECT source_table,record_key,row_fingerprint,'verified','account_event_submission',$1,event_id,created_at,true,'isolated-test-proof','fixture proof only','test'
    FROM companion_reward_ops.raw_candidates WHERE identity_hash=$2 AND event_id=$3`, [userId, hash, event]);
}
async function noteEvidence(hash: string, userId: string) {
  await pool.query(`INSERT INTO companion_reward_ops.submission_evidence
    (source_table,record_key,row_fingerprint,decision,submission_origin,confirmed_user_id,proven_target_id,submitted_at,valid_submission,evidence_ref,review_note,reviewed_by)
    SELECT source_table,record_key,row_fingerprint,'verified','account_note_submission',$1,'first',created_at,true,'isolated-note-proof','fixture proof only','test'
    FROM companion_reward_ops.raw_candidates WHERE identity_hash=$2 AND source='niuren_note'`, [userId, hash]);
}

describe("real PostgreSQL interaction rewards", () => {
  it("awards notes once per account across concurrent submissions, deletion, review and days", async () => {
    const { session, hash } = await login();
    const notes = await Promise.all(["第一张有效便利贴", "第二张有效便利贴", "第三张有效便利贴"].map(content => submitNiurenNote(hash, "牛友", content, session)));
    expect(notes.reduce((sum, note) => sum + note.reward.awardedPoints, 0)).toBe(20);
    expect((await ledger())[0]).toMatchObject({ source: "niuren_note", reference_id: "first", amount: "20" });
    expect((await pool.query("SELECT actor_kind,event_id,record_key FROM interaction_reward_submissions")).rows).toEqual(
      expect.arrayContaining(notes.map(note => ({ actor_kind: "account", event_id: null, record_key: note.id }))));
    await expect(submitNiurenNote(hash, "牛友", "第四张有效便利贴", session)).rejects.toThrow("已经贴了 3 张");
    await reviewNiurenNote(notes[0].id, "rejected", "test-admin");
    await pool.query("DELETE FROM niuren_notes WHERE id=$1", [notes[0].id]);
    await pool.query("UPDATE niuren_notes SET created_at=NOW()-interval '2 days'");
    expect((await submitNiurenNote(hash, "牛友", "删除后再次贴上", session)).reward.awardedPoints).toBe(0);
    await expect(submitNiurenNote(hash, "牛友", "删除后再次贴上", session)).rejects.toThrow("已经贴过");
    expect(await stats()).toMatchObject({ available_points: "20", lifetime_earned_points: "20" });
    expect(await ledger()).toHaveLength(1);
  });
  it("does not reward anonymous notes, merges, reads or likes; rewards a later real account submission", async () => {
    const { session, hash } = await login();
    const guest = "e".repeat(64);
    await pool.query("INSERT INTO interaction_identities(id,kind) VALUES($1,'anonymous')", [guest]);
    const note = await submitNiurenNote(guest, "访客", "匿名期间写的便利贴");
    expect(note.reward.awardedPoints).toBe(0);
    expect(await stats()).toBeUndefined();
    await pool.query("INSERT INTO auth_pending_imports(user_id,anonymous_hash) VALUES($1,$2)", [session.user.id, guest]);
    await mergeAnonymousData(session, guest);
    await reviewNiurenNote(note.id, "approved", "test-admin");
    await getNiurenNotes(undefined, hash);
    await setNiurenNoteLike(note.id, hash, true);
    expect(await ledger()).toHaveLength(0);
    expect((await pool.query("SELECT actor_kind,user_id FROM interaction_reward_submissions")).rows).toEqual([{ actor_kind: "anonymous", user_id: null }]);
    expect((await pool.query("SELECT qualification FROM companion_reward_ops.assess_candidates(NOW()+interval '1 day')")).rows)
      .toEqual([{ qualification: "needs_review_submission_identity" }]);
    expect((await submitNiurenNote(hash, "牛友", "现在登录后发布的新内容", session)).reward.awardedPoints).toBe(20);
  });
  it.each(["ledger", "wallet", "provenance"])("rolls note submission and rewards back on %s failure", async failure => {
    const { session, hash } = await login();
    const table = { ledger: "companion_points_ledger", wallet: "user_companion_stats", provenance: "interaction_reward_submissions" }[failure];
    await pool.query(`CREATE FUNCTION note_reward_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected note failure'; END $$;
      CREATE TRIGGER note_reward_failure BEFORE ${failure === "wallet" ? "UPDATE" : "INSERT"} ON ${table} FOR EACH ROW EXECUTE FUNCTION note_reward_failure()`);
    try {
      await expect(submitNiurenNote(hash, "牛友", "应该回滚的便利贴", session)).rejects.toThrow("injected note failure");
      expect((await pool.query("SELECT * FROM niuren_notes")).rowCount).toBe(0);
      expect((await pool.query("SELECT * FROM interaction_reward_submissions")).rowCount).toBe(0);
      expect(await ledger()).toHaveLength(0);
      expect(await stats()).toBeUndefined();
    } finally { await pool.query(`DROP TRIGGER note_reward_failure ON ${table}; DROP FUNCTION note_reward_failure()`); }
  });
  it.each(["banned", "retired", "revoked"])("rejects %s note credentials without writing content", async kind => {
    const { session, hash } = await login();
    if (kind === "banned") await pool.query("UPDATE auth_users SET banned=true WHERE id=$1", [session.user.id]);
    if (kind === "retired") await pool.query("UPDATE interaction_identities SET kind='retired',user_id=NULL WHERE id=$1", [hash]);
    if (kind === "revoked") await pool.query("DELETE FROM auth_sessions WHERE id=$1", [session.session.id]);
    await expect(submitNiurenNote(hash, "牛友", "无效身份不能提交", session)).rejects.toThrow();
    expect((await pool.query("SELECT * FROM niuren_notes")).rowCount).toBe(0);
    expect(await ledger()).toHaveLength(0);
  });
  it.each([true, false])("shares one note reward between backfill and realtime (realtime first: %s)", async realtimeFirst => {
    const { session, hash } = await login();
    await submitNiurenNote(hash, "牛友", "第一张历史便利贴");
    await submitNiurenNote(hash, "牛友", "第二张历史便利贴");
    await pool.query("UPDATE niuren_notes SET created_at=NOW()-interval '2 days'");
    const cutoff = new Date(Date.now() - 1000).toISOString();
    expect((await pool.query("SELECT qualification FROM companion_reward_ops.assess_candidates($1)", [cutoff])).rows)
      .toEqual([{ qualification: "needs_review_submission_identity" }, { qualification: "needs_review_submission_identity" }]);
    await noteEvidence(hash, session.user.id);
    // Auxiliary schema can be upgraded/reinstalled without losing evidence.
    await ops("00-structure.sql", {});
    await ops("20-preview.sql", { cutoff });
    expect(await stats()).toBeUndefined();
    expect(await ledger()).toHaveLength(0);
    expect((await pool.query("SELECT source,reference_id,amount FROM companion_reward_ops.eligible_rewards($1)", [cutoff])).rows)
      .toEqual([{ source: "niuren_note", reference_id: "first", amount: 20 }]);
    if (realtimeFirst) expect((await submitNiurenNote(hash, "牛友", "现在的新便利贴", session)).reward.awardedPoints).toBe(20);
    const runId = randomUUID();
    const params = { run_id: runId, cutoff, rule_version: "1", approved_by: "isolated-test", confirm: "APPLY_INTERACTION_POINTS" };
    await ops("30-apply.sql", params);
    await ops("30-apply.sql", params);
    await ops("30-apply.sql", { ...params, run_id: randomUUID(), rule_version: "2" });
    if (!realtimeFirst) expect((await submitNiurenNote(hash, "牛友", "现在的新便利贴", session)).reward.awardedPoints).toBe(0);
    expect(await stats()).toMatchObject({ available_points: "20", lifetime_earned_points: "20" });
    expect(await ledger()).toHaveLength(1);
    await ops("40-reconcile.sql", { run_id: runId });
    await ops("50-notifications.sql", { run_id: runId });
    await ops("50-notifications.sql", { run_id: runId });
    expect((await pool.query("SELECT amount FROM point_reward_notifications")).rows).toEqual(realtimeFirst ? [] : [{ amount: "20" }]);
  });
  it("excludes seeded notes and keeps deleted or stale evidence pending review", async () => {
    const { session, hash } = await login();
    await pool.query(`INSERT INTO niuren_notes(device_id_hash,nickname,content,created_at)
      VALUES(md5('initial-1')||md5('initial-1:device'),'种子','系统初始内容',NOW()-interval '2 days')`);
    const note = await submitNiurenNote(hash, "牛友", "待核验的历史便利贴");
    await noteEvidence(hash, session.user.id);
    await pool.query("UPDATE niuren_notes SET content='内容发生变化' WHERE id=$1", [note.id]);
    expect((await pool.query("SELECT qualification FROM companion_reward_ops.assess_candidates(NOW()+interval '1 day') ORDER BY record_key")).rows)
      .toEqual([{ qualification: "excluded_system_fixture" }, { qualification: "needs_review_stale_evidence" }]);
    await pool.query("DELETE FROM niuren_notes WHERE id=$1", [note.id]);
    await pool.query(`INSERT INTO auth_audit_events(action,actor,details) VALUES('delete-content','isolated-test',jsonb_build_object('section','notes','id',$1::text))`, [note.id]);
    expect((await pool.query("SELECT qualification FROM companion_reward_ops.assess_candidates(NOW()+interval '1 day') WHERE source='niuren_note' AND record_key=$1", [note.id])).rows)
      .toEqual([{ qualification: "needs_review_deleted_record" }]);
    expect(await ledger()).toHaveLength(0);
  });
  it("awards a newly logged-in rating once, allows edits, and targets the event", async () => {
    const { session, hash } = await login();
    const results = await Promise.all([1, 5, 2, 4].map(score => saveEventRating("event-a", hash, score, session)));
    expect(results.reduce((n, r) => n + r.reward.awardedPoints, 0)).toBe(20);
    expect(await stats()).toMatchObject({ available_points: "20", lifetime_earned_points: "20", total_companion_seconds: "0" });
    expect(await ledger()).toHaveLength(1);
    expect((await ledger())[0]).toMatchObject({ source: "event_rating", reference_id: "event:event-a", amount: "20" });
    expect((await pool.query("SELECT * FROM interaction_reward_submissions")).rows).toHaveLength(4);
    expect((await pool.query(`SELECT count(*)::int AS n FROM interaction_reward_submissions s
      JOIN companion_reward_ops.raw_candidates c ON c.record_key=s.record_key AND c.source=s.source`)).rows[0].n).toBe(4);
  });
  it("does not reward edits to historical or anonymously merged ratings", async () => {
    const { session, hash } = await login();
    await saveEventRating("old", hash, 1);
    expect((await saveEventRating("old", hash, 5, session)).reward.awardedPoints).toBe(0);
    const guest = "c".repeat(64);
    await pool.query("INSERT INTO interaction_identities(id,kind) VALUES($1,'anonymous')", [guest]);
    await saveEventRating("merged", guest, 3);
    await pool.query("INSERT INTO auth_pending_imports(user_id,anonymous_hash) VALUES($1,$2)", [session.user.id, guest]);
    await mergeAnonymousData(session, guest);
    expect((await saveEventRating("merged", hash, 4, session)).reward.awardedPoints).toBe(0);
    expect(await ledger()).toHaveLength(0);
  });
  it("awards comments on submission, independent of review, delete/repost and score", async () => {
    const { session, hash } = await login();
    const first = await submitEventComment("event-a", hash, "第一条有效留言", session);
    expect(first.reward.awardedPoints).toBe(20);
    await pool.query("DELETE FROM event_comments WHERE id=$1", [first.id]);
    expect((await submitEventComment("event-a", hash, "删除后重新留言", session)).reward.awardedPoints).toBe(0);
    expect((await saveEventRating("event-a", hash, 1, session)).reward.awardedPoints).toBe(20);
    expect(await stats()).toMatchObject({ available_points: "40", lifetime_earned_points: "40" });
    expect((await ledger()).map(r => r.source).sort()).toEqual(["event_comment", "event_rating"]);
  });
  it("keeps existing comment rate and duplicate limits, with no award on rejected writes", async () => {
    const { session, hash } = await login();
    await submitEventComment("event-a", hash, "相同内容的留言", session);
    await expect(submitEventComment("event-a", hash, "相同内容的留言", session)).rejects.toThrow("已经提交");
    await submitEventComment("event-a", hash, "第二条不同的留言", session);
    await expect(submitEventComment("event-a", hash, "第三条不同的留言", session)).rejects.toThrow("有点多");
    expect(await ledger()).toHaveLength(1);
  });
  it("shares Shanghai-date qualification across web/live, including midnight", async () => {
    const { session } = await login();
    const { token } = await createOrRotateLiveCheckinToken(session.user.id);
    const date = new Date("2026-10-10T15:59:59Z");
    const results = await Promise.all([
      checkInUser(session.user.id, { now: date, session }),
      checkInUser(session.user.id, { now: date, source: "live", liveToken: token }),
    ]);
    expect(results.map(r => r.reward.awardedPoints).sort()).toEqual([0, 10]);
    expect((await checkInUser(session.user.id, { now: new Date(+date + 1000), session })).reward.awardedPoints).toBe(10);
    expect((await ledger()).map(r => r.reference_id)).toEqual(["day:2026-10-10", "day:2026-10-11"]);
  });
  it("does not backfill an old check-in merely because it is submitted again", async () => {
    const { session } = await login();
    const date = new Date("2026-10-10T04:00:00Z");
    await checkInUser(session.user.id, date);
    expect((await checkInUser(session.user.id, { now: date, session })).reward.awardedPoints).toBe(0);
    expect(await ledger()).toHaveLength(0);
  });
  it("does not introduce a daily interaction cap", async () => {
    const { session, hash } = await login();
    for (let n = 0; n < 5; n++) await saveEventRating(`event-${n}`, hash, 1, session);
    expect((await stats()).available_points).toBe("100");
  });
  it("anonymous requests do not initialize wallets or gain points", async () => {
    const hash = "d".repeat(64);
    await pool.query("INSERT INTO interaction_identities(id,kind) VALUES($1,'anonymous')", [hash]);
    expect((await saveEventRating("guest", hash, 5)).reward.awardedPoints).toBe(0);
    expect((await submitEventComment("guest", hash, "匿名留言内容")).reward.awardedPoints).toBe(0);
    expect(await stats()).toBeUndefined();
    expect(await ledger()).toHaveLength(0);
  });
  it.each(["banned", "retired", "revoked"])("rejects stale %s credentials within the write transaction", async kind => {
    const { session, hash } = await login();
    if (kind === "banned") await pool.query("UPDATE auth_users SET banned=true WHERE id=$1", [session.user.id]);
    if (kind === "retired") await pool.query("UPDATE interaction_identities SET kind='retired',user_id=NULL WHERE id=$1", [hash]);
    if (kind === "revoked") await pool.query("DELETE FROM auth_sessions WHERE id=$1", [session.session.id]);
    await expect(saveEventRating("blocked", hash, 5, session)).rejects.toThrow();
    await expect(checkInUser(session.user.id, { session })).rejects.toThrow();
    expect(await ledger()).toHaveLength(0);
    expect((await pool.query("SELECT * FROM event_ratings")).rowCount).toBe(0);
  });
  it("rechecks a revoked live token before writing", async () => {
    const { session } = await login();
    const { token } = await createOrRotateLiveCheckinToken(session.user.id);
    await revokeLiveCheckinToken(session.user.id);
    await expect(checkInUser(session.user.id, { source: "live", liveToken: token })).rejects.toThrow("联动码无效");
    expect((await pool.query("SELECT * FROM user_checkins")).rowCount).toBe(0);
  });
  it.each(["ledger", "wallet", "provenance"])("rolls the original interaction and all accounting back on %s failure", async failure => {
    const { session, hash } = await login();
    const table = { ledger: "companion_points_ledger", wallet: "user_companion_stats", provenance: "interaction_reward_submissions" }[failure];
    const operation = failure === "wallet" ? "UPDATE" : "INSERT";
    await pool.query(`CREATE FUNCTION reward_test_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected reward failure'; END $$;
      CREATE TRIGGER reward_test_failure BEFORE ${operation} ON ${table} FOR EACH ROW EXECUTE FUNCTION reward_test_failure()`);
    try {
      await expect(saveEventRating("rollback", hash, 5, session)).rejects.toThrow("injected reward failure");
      expect((await pool.query("SELECT * FROM event_ratings")).rowCount).toBe(0);
      expect((await pool.query("SELECT * FROM event_rating_aggregates")).rowCount).toBe(0);
      expect((await pool.query("SELECT * FROM interaction_reward_submissions")).rowCount).toBe(0);
      expect(await ledger()).toHaveLength(0);
      expect(await stats()).toBeUndefined();
    } finally { await pool.query(`DROP TRIGGER reward_test_failure ON ${table}; DROP FUNCTION reward_test_failure()`); }
  });
  it("serializes rewards and heartbeat without losing increments or changing timers", async () => {
    const { session, hash } = await login();
    let now = new Date();
    const repo = new CompanionRepository(pool, async () => now);
    const authority = () => ({ roomId: randomUUID(), externalRoomId: "116864", status: "live" as const,
      observedAt: now.toISOString(), validUntil: new Date(+now + 120000).toISOString(),
      liveSessionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", liveStartedAt: null, source: "m.huya.com:HNF_GLOBAL_INIT" as const });
    const created = await repo.createSession(session, randomUUID(), authority());
    now = new Date(+now + 60_000);
    await Promise.all([repo.heartbeat(session, created.sessionId, 1, authority()), saveEventRating("parallel", hash, 2, session), checkInUser(session.user.id, { session }), submitNiurenNote(hash, "牛友", "和陪伴计账同时提交", session)]);
    expect(await stats()).toMatchObject({ available_points: "51", lifetime_earned_points: "51", total_companion_seconds: "60" });
    expect((await ledger()).map(r => Number(r.balance_after)).sort((a,b) => a-b).at(-1)).toBe(51);
  });
  it("shares SQL keys with realtime, ignores rule_version for dedupe, and preserves read-only preview", async () => {
    const { session, hash } = await login();
    await saveEventRating("historical", hash, 3);
    await evidence(hash, session.user.id, "historical");
    const cutoff = new Date(Date.now() - 1000).toISOString();
    await pool.query("UPDATE event_ratings SET created_at=NOW()-interval '1 hour',updated_at=NOW()-interval '1 hour'");
    await pool.query("TRUNCATE companion_reward_ops.submission_evidence");
    await evidence(hash, session.user.id, "historical");
    await ops("20-preview.sql", { cutoff });
    expect(await stats()).toBeUndefined();
    expect(await ledger()).toHaveLength(0);
    const runId = randomUUID();
    const params = { run_id: runId, cutoff, rule_version: "1", approved_by: "isolated-test", confirm: "APPLY_INTERACTION_POINTS" };
    await ops("30-apply.sql", params);
    await ops("30-apply.sql", params);
    await ops("30-apply.sql", { ...params, run_id: randomUUID(), rule_version: "2" });
    expect((await stats()).available_points).toBe("20");
    expect(await ledger()).toHaveLength(1);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock_shared(731126,11)");
      const wallet = await lockRewardWallet(client, { userId: session.user.id, sessionId: session.session.id }, hash);
      expect((await awardInteractionPoints(client, wallet, "event_rating", "historical")).awardedPoints).toBe(0);
      await client.query("COMMIT");
    } finally { client.release(); }
    for (const source of ["daily_checkin", "event_rating", "event_comment", "niuren_note"] as const) {
      const target = source === "daily_checkin" ? "2026-10-10" : source === "niuren_note" ? "first" : "activity-id";
      const rule = interactionRewardRule(source, target);
      const sql = (await pool.query("SELECT companion_reward_ops.reward_reference_id($1,$2) AS ref,companion_reward_ops.reward_amount($1) AS amount", [source, target])).rows[0];
      expect(sql).toEqual({ ref: rule.referenceId, amount: rule.amount });
    }
    await ops("40-reconcile.sql", { run_id: runId });
    await ops("50-notifications.sql", { run_id: runId });
    await ops("50-notifications.sql", { run_id: runId });
    expect((await pool.query("SELECT amount FROM point_reward_notifications")).rows).toEqual([{ amount: "20" }]);
  });
  it("keeps unproven current account ownership pending review", async () => {
    const { hash } = await login();
    await saveEventRating("unproven", hash, 3);
    const rows = await pool.query("SELECT qualification FROM companion_reward_ops.assess_candidates(NOW()+interval '1 day')");
    expect(rows.rows).toEqual([{ qualification: "needs_review_submission_identity" }]);
    expect(await ledger()).toHaveLength(0);
  });
  it("exposes committed rewards in write responses and never grants on GET", async () => {
    const { cookie } = await login();
    const { timelineEvents } = await import("@/lib/timeline-events");
    const eventId = timelineEvents[0].id;
    const ratingRoute = await import("@/app/api/v1/events/[id]/rating/route");
    const commentsRoute = await import("@/app/api/v1/events/[id]/comments/route");
    const checkinRoute = await import("@/app/api/account/check-in/route");
    const notesRoute = await import("@/app/api/v1/notes/route");
    const context = { params: Promise.resolve({ id: eventId }) };
    expect((await ratingRoute.GET(request(`/api/v1/events/${eventId}/rating`, undefined, cookie), context)).status).toBe(200);
    expect(await ledger()).toHaveLength(0);
    expect((await notesRoute.GET(request("/api/v1/notes", undefined, cookie))).status).toBe(200);
    expect(await ledger()).toHaveLength(0);
    const note = await notesRoute.POST(request("/api/v1/notes", { nickname: "牛友", content: "通过真实 API 发布便利贴" }, cookie));
    expect(note.status).toBe(201);
    expect((await note.json()).reward).toMatchObject({ awardedPoints: 20, rewardId: expect.any(String) });
    const rating = await ratingRoute.PUT(request(`/api/v1/events/${eventId}/rating`, { score: 1 }, cookie, "PUT"), context);
    expect((await rating.json()).reward).toMatchObject({ awardedPoints: 20, rewardId: expect.any(String) });
    const comment = await commentsRoute.POST(request(`/api/v1/events/${eventId}/comments`, { content: "一条有效活动留言" }, cookie), context);
    expect((await comment.json()).reward.awardedPoints).toBe(20);
    const checkin = await checkinRoute.POST(request("/api/account/check-in", {}, cookie));
    expect((await checkin.json()).reward.awardedPoints).toBe(10);
    expect((await checkinRoute.POST(request("/api/account/check-in", {}))).status).toBe(401);
  });
  it("requires login and same origin for notification acknowledgement, scopes read state by account", async () => {
    const a = await login();
    const b = await login();
    const route = await import("@/app/api/account/point-notifications/route");
    const path = "/api/account/point-notifications";
    const id = randomUUID();
    await pool.query("INSERT INTO point_reward_notifications(id,user_id,backfill_run_id,amount) VALUES($1,$2,$3,40)", [id, a.session.user.id, randomUUID()]);
    expect((await route.GET(request(path))).status).toBe(401);
    expect((await (await route.GET(request(path, undefined, b.cookie))).json()).notifications).toEqual([]);
    await route.POST(request(path, { id }, b.cookie));
    expect((await (await route.GET(request(path, undefined, a.cookie))).json()).notifications).toEqual([{ id, amount: 40 }]);
    expect(await ledger()).toHaveLength(0);
    const foreign = request(path, { id }, a.cookie); foreign.headers.set("origin", "https://evil.example");
    expect((await route.POST(foreign)).status).toBe(403);
    expect((await route.POST(request(path, { id }, a.cookie))).status).toBe(200);
    expect((await route.POST(request(path, { id }, a.cookie))).status).toBe(200);
    expect((await (await route.GET(request(path, undefined, a.cookie))).json()).notifications).toEqual([]);
    expect(await stats()).toBeUndefined();
  });
});
