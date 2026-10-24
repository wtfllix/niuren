import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { randomUUID } from "node:crypto";
import EmbeddedPostgres from "embedded-postgres";
import { Client, type Pool } from "pg";
import { NextRequest } from "next/server";
import type { AccountSession } from "@/lib/account-server";
import type { DanmuRoomLiveStatus } from "@/lib/danmu/types";
import { CompanionRepository } from "@/lib/companion/repository";
import { CompanionStoreRepository } from "@/lib/companions/repository";
import { atomicJsonWrite, readCatalog } from "@/lib/companions/catalog";
import { defaultCompanion } from "@/lib/companions/types";
import { storeState } from "@/lib/companions/service";

const mail = vi.hoisted(() => new Map<string, string>());
const listener = vi.hoisted(() => ({ value: null as DanmuRoomLiveStatus | null }));
vi.mock("@/lib/auth-mail", () => ({ sendLoginCode: async (email: string, otp: string) => { mail.set(email, otp); } }));
vi.mock("@/lib/companion/live-status", async (original) => ({
  ...await original<typeof import("@/lib/companion/live-status")>(),
  getCompanionLiveAuthority: async () => listener.value,
}));

let postgres: EmbeddedPostgres;
let pool: Pool;
let repository: CompanionRepository;
let now: Date;
let accounts: typeof import("@/lib/account-server");
let authRoute: typeof import("@/app/api/auth/[...all]/route");
let statsRoute: typeof import("@/app/api/v1/companion/stats/route");
let createRoute: typeof import("@/app/api/v1/companion/sessions/route");
let heartbeatRoute: typeof import("@/app/api/v1/companion/sessions/[id]/heartbeat/route");
let endRoute: typeof import("@/app/api/v1/companion/sessions/[id]/end/route");
let accountNumber = 0;
let catalogDirectory: string;
let storeRepo: CompanionStoreRepository;
let storeRoute: typeof import("@/app/api/v1/companion/store/route");
let purchaseRoute: typeof import("@/app/api/v1/companion/store/purchase/route");
let equipRoute: typeof import("@/app/api/v1/companion/store/equip/route");
let manageStoreRoute: typeof import("@/app/api/manage/companions/route");
const storeProduct = { ...defaultCompanion, id: "pajama", name: "睡衣牛崽", price: 1200, sortOrder: 20 };
const origin = "http://localhost:3000";
const base = "/api/v1/companion";
const t0 = new Date("2026-10-10T04:00:00Z");
const advance = (seconds: number) => { now = new Date(+now + seconds * 1000); };
const authority = (status: DanmuRoomLiveStatus["status"] = "live"): DanmuRoomLiveStatus => ({
  roomId: "12345678-1234-4234-8234-123456789012", externalRoomId: "116864", status,
  observedAt: new Date(+now - 1000).toISOString(), validUntil: new Date(+now + 120_000).toISOString(),
  liveSessionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", liveStartedAt: null, source: "m.huya.com:HNF_GLOBAL_INIT",
});

beforeAll(async () => {
  const socket = createServer();
  await new Promise<void>((resolve, reject) => { socket.once("error", reject); socket.listen(0, "127.0.0.1", resolve); });
  const port = (socket.address() as { port: number }).port;
  await new Promise<void>((resolve) => socket.close(() => resolve()));
  postgres = new EmbeddedPostgres({ databaseDir: await mkdtemp(join(tmpdir(), "niuren-companion-")), port,
    user: "postgres", password: "test-only-password", persistent: false, onLog: () => {}, onError: () => {} });
  await postgres.initialise();
  await postgres.start();
  vi.stubEnv("AUTH_ENABLED", "true");
  vi.stubEnv("DATABASE_URL", `postgresql://postgres:test-only-password@127.0.0.1:${port}/postgres`);
  vi.stubEnv("DATABASE_SSL", "false");
  vi.stubEnv("BETTER_AUTH_SECRET", "integration-only-companion-auth-secret-2026");
  vi.stubEnv("BETTER_AUTH_URL", origin);
  vi.stubEnv("RATING_COOKIE_SECRET", "integration-only-companion-rating-secret-2026");
  pool = (await import("@/lib/database")).getDatabasePool()!;
  for (const file of (await readdir("deploy/postgres")).filter((file) => file.endsWith(".sql")).sort()) {
    await pool.query(await readFile(join("deploy/postgres", file), "utf8"));
  }
  accounts = await import("@/lib/account-server");
  authRoute = await import("@/app/api/auth/[...all]/route");
  statsRoute = await import("@/app/api/v1/companion/stats/route");
  createRoute = await import("@/app/api/v1/companion/sessions/route");
  heartbeatRoute = await import("@/app/api/v1/companion/sessions/[id]/heartbeat/route");
  endRoute = await import("@/app/api/v1/companion/sessions/[id]/end/route");
  catalogDirectory = await mkdtemp(join(tmpdir(), "niuren-store-integration-"));
  vi.stubEnv("COMPANION_DATA_DIR", catalogDirectory);
  await readCatalog();
  storeRepo = new CompanionStoreRepository(pool, "companion-store");
  storeRoute = await import("@/app/api/v1/companion/store/route");
  purchaseRoute = await import("@/app/api/v1/companion/store/purchase/route");
  equipRoute = await import("@/app/api/v1/companion/store/equip/route");
  manageStoreRoute = await import("@/app/api/manage/companions/route");
  vi.spyOn(await import("@/lib/companion/server"), "companionRepository").mockImplementation(() => repository);
}, 60_000);

beforeEach(async () => {
  now = new Date(t0);
  listener.value = authority();
  mail.clear();
  global.niurenCompanionLimits?.clear();
  await pool.query("TRUNCATE auth_identity_ids,auth_audit_events,auth_request_limits,auth_rate_limits,auth_verifications RESTART IDENTITY CASCADE");
  await atomicJsonWrite(join(catalogDirectory, "catalog.json"), [defaultCompanion, storeProduct]);
  await atomicJsonWrite(join(catalogDirectory, "categories.json"), [{ id: "daily", name: "日常", sortOrder: 10, enabled: true }, { id: "limited", name: "限定", sortOrder: 20, enabled: true }]);
  repository = new CompanionRepository(pool, async () => new Date(now));
});
afterAll(async () => {
  vi.restoreAllMocks();
  let drain: Client | undefined;
  try {
    if (pool) {
      drain = new Client({ connectionString: pool.options.connectionString });
      await drain.connect();
      await pool.end();
      // pg Pool.end may resolve before the backend/socket teardown completes.
      // Wait for the actual test connections to disappear before stopping Postgres.
      let remaining = 1;
      for (let attempt = 0; attempt < 100 && remaining; attempt++) {
        remaining = (await drain.query<{ n: number }>(
          "SELECT COUNT(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND backend_type='client backend' AND pid<>pg_backend_pid()",
        )).rows[0].n;
        if (remaining) await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(remaining, "companion test connections must finish closing").toBe(0);
    }
  } finally {
    global.niurenDatabasePool = undefined;
    await drain?.end();
    await postgres?.stop();
    if (catalogDirectory) await rm(catalogDirectory, { recursive: true, force: true });
    vi.unstubAllEnvs();
  }
}, 30_000);

function request(path: string, body?: object, cookie = "") {
  return new NextRequest(`${origin}${path}`, { method: body ? "POST" : "GET",
    headers: { origin, "content-type": "application/json", "x-real-ip": "127.0.0.1", cookie },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
async function login() {
  const email = `companion-${++accountNumber}@example.com`;
  const jar = new Map<string, string>();
  for (const [path, body] of [
    ["email-otp/send-verification-otp", { email, type: "sign-in" }],
    ["sign-in/email-otp", { email, get otp() { return mail.get(email); } }],
  ] as const) {
    const cookie = [...jar].map(([key, value]) => `${key}=${value}`).join("; ");
    const response = await authRoute.POST(request(`/api/auth/${path}`, body, cookie), { params: Promise.resolve({ all: path.split("/") }) });
    expect(response.status, await response.clone().text()).toBe(200);
    for (const header of response.headers.getSetCookie()) {
      const [entry] = header.split(";");
      const separator = entry.indexOf("=");
      jar.set(entry.slice(0, separator), entry.slice(separator + 1));
    }
  }
  const cookie = [...jar].map(([key, value]) => `${key}=${value}`).join("; ");
  return { cookie, session: await accounts.requireAccount(new Headers({ cookie })) };
}
async function loginAdmin() {
  const user = await login();
  await pool.query("UPDATE auth_users SET role='admin' WHERE id=$1", [user.session.user.id]);
  return user;
}
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const create = (session: AccountSession, key = randomUUID(), value = authority()) => repository.createSession(session, key, value);
const heartbeat = (session: AccountSession, id: string, seq: number, value: DanmuRoomLiveStatus | null = authority()) => repository.heartbeat(session, id, seq, value);
const storedStats = async () => (await pool.query("SELECT * FROM user_companion_stats")).rows[0];
const ledger = async () => (await pool.query("SELECT * FROM companion_points_ledger ORDER BY id")).rows;

describe("companion PostgreSQL sessions and accounting", () => {
  const liveA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const liveB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  it("keeps broadcast time across midnight while daily accounting splits and reload resumes it", async () => {
    now = new Date("2026-10-10T23:59:15+08:00");
    const { session } = await login();
    const value = await create(session);
    expect(value.broadcast).toEqual({ id: liveA, companionSeconds: 0 });
    advance(30);
    await heartbeat(session, value.sessionId, 1);
    advance(30);
    const result = await heartbeat(session, value.sessionId, 2);
    expect(result.broadcast).toEqual({ id: liveA, companionSeconds: 60 });
    expect(result.stats).toMatchObject({ todayCompanionSeconds: 15, totalCompanionSeconds: 60, lifetimeEarnedPoints: 1 });
    expect((await create(session)).broadcast).toEqual(result.broadcast);
    expect(await repository.readBroadcast(session.user.id, authority())).toEqual(result.broadcast);
  });

  it("switches live broadcasts without crediting their gap and preserves the point remainder", async () => {
    const { session } = await login();
    const value = await create(session);
    advance(45);
    expect((await heartbeat(session, value.sessionId, 1)).broadcast?.companionSeconds).toBe(45);
    advance(30);
    const next = { ...authority(), liveSessionId: liveB };
    expect(await heartbeat(session, value.sessionId, 2, next)).toMatchObject({
      creditedSeconds: 0, earnedPoints: 0, broadcast: { id: liveB, companionSeconds: 0 },
    });
    advance(30);
    const result = await heartbeat(session, value.sessionId, 3, { ...authority(), liveSessionId: liveB });
    expect(result).toMatchObject({ creditedSeconds: 30, earnedPoints: 1, broadcast: { id: liveB, companionSeconds: 30 } });
    expect(await storedStats()).toMatchObject({ total_companion_seconds: "75", point_remainder_seconds: 15 });
    const rows = (await pool.query("SELECT live_session_id,companion_seconds::text AS seconds FROM user_companion_live_sessions ORDER BY live_session_id")).rows;
    expect(rows).toEqual([{ live_session_id: liveA, seconds: "45" }, { live_session_id: liveB, seconds: "30" }]);
  });

  it("ACKs delayed old authority without reverting a newer broadcast or consuming its pending time", async () => {
    const { session } = await login();
    const first = await create(session);
    const second = await create(session);
    const old = authority();
    advance(30);
    await heartbeat(session, first.sessionId, 1, { ...authority(), liveSessionId: liveB });
    advance(10);
    expect(await heartbeat(session, second.sessionId, 1, old)).toMatchObject({
      ackSeq: 1, liveStatus: "unknown", creditedSeconds: 0, broadcast: { id: liveB, companionSeconds: 0 },
    });
    expect((await create(session, randomUUID(), old)).broadcast?.id).toBe(liveB);
    expect((await storedStats()).presence_live_session_id).toBe(liveB);
    advance(20);
    expect(await heartbeat(session, first.sessionId, 2, { ...authority(), liveSessionId: liveB })).toMatchObject({
      creditedSeconds: 30, broadcast: { id: liveB, companionSeconds: 30 },
    });
  });

  it("keeps broadcast totals for OFFLINE/UNKNOWN and waits for a baseline when LIVE returns", async () => {
    const { session } = await login();
    const value = await create(session);
    advance(30);
    await heartbeat(session, value.sessionId, 1);
    for (const [seq, status] of [[2, "offline"], [3, "unknown"], [4, "live"]] as const) {
      advance(30);
      expect(await heartbeat(session, value.sessionId, seq, authority(status))).toMatchObject({
        creditedSeconds: 0, broadcast: { id: liveA, companionSeconds: 30 },
      });
    }
    advance(30);
    expect((await heartbeat(session, value.sessionId, 5)).broadcast?.companionSeconds).toBe(60);
  });

  it("shares one broadcast counter across simultaneous devices and duplicate retries", async () => {
    const { session } = await login();
    const sessions = await Promise.all(Array.from({ length: 20 }, () => create(session)));
    advance(60);
    const result = await Promise.all(sessions.map(value => heartbeat(session, value.sessionId, 1)));
    expect(result.reduce((sum, value) => sum + value.creditedSeconds, 0)).toBe(60);
    expect(result.every(value => value.broadcast?.companionSeconds === 60)).toBe(true);
    advance(30);
    expect((await heartbeat(session, sessions[0].sessionId, 1)).broadcast?.companionSeconds).toBe(60);
    expect((await ledger()).length).toBe(1);
  });

  it("accepts the legacy listener contract without interrupting global points", async () => {
    const { session } = await login();
    const legacy = () => ({ ...authority(), liveSessionId: undefined });
    const value = await create(session, randomUUID(), legacy());
    advance(60);
    expect(await heartbeat(session, value.sessionId, 1, legacy())).toMatchObject({
      earnedPoints: 1, broadcast: null,
    });
  });
  it("initializes first presence, retries the same creation key, and preserves a recent cursor for a new window", async () => {
    const { session } = await login();
    const key = randomUUID();
    const first = await create(session, key);
    expect(first).toMatchObject({ ackSeq: 0, liveStatus: "live", stats: { totalCompanionSeconds: 0, availablePoints: 0 } });
    advance(10);
    expect((await create(session, key)).sessionId).toBe(first.sessionId);
    const second = await create(session);
    expect(second.sessionId).not.toBe(first.sessionId);
    expect((await storedStats()).presence_cursor_at).toEqual(t0);
    expect((await pool.query("SELECT COUNT(*)::int AS n FROM companion_sessions")).rows[0].n).toBe(2);
    advance(20);
    expect((await heartbeat(session, second.sessionId, 1)).creditedSeconds).toBe(30);
  });

  it("serializes concurrent creation retries into one session", async () => {
    const { session } = await login();
    const key = randomUUID();
    const results = await Promise.all(Array.from({ length: 20 }, () => create(session, key)));
    expect(new Set(results.map((result) => result.sessionId)).size).toBe(1);
  });

  it("resets stale or status-changing creation baselines, but a retried create never advances them", async () => {
    const { session } = await login();
    const key = randomUUID();
    await create(session, key);
    advance(30);
    await create(session, randomUUID(), authority("offline"));
    expect(await storedStats()).toMatchObject({ presence_status: "offline", total_companion_seconds: "0" });
    advance(30);
    await create(session, key, authority());
    expect((await storedStats()).presence_status).toBe("offline");
    advance(76);
    await create(session);
    expect((await storedStats()).presence_cursor_at).toEqual(now);
    expect((await storedStats()).presence_status).toBe("live");
  });

  it("interleaves two devices using user presence rather than per-session duration", async () => {
    const { session } = await login();
    const a = await create(session);
    const b = await create(session);
    advance(20);
    expect((await heartbeat(session, a.sessionId, 1)).creditedSeconds).toBe(20);
    advance(10);
    expect((await heartbeat(session, b.sessionId, 1)).creditedSeconds).toBe(10);
    advance(30);
    const result = await heartbeat(session, a.sessionId, 2);
    expect(result.stats.totalCompanionSeconds).toBe(60);
    expect(result.earnedPoints).toBe(1);
  });

  it("100 concurrent sessions at +30 seconds credit only 30 seconds", async () => {
    const { session } = await login();
    const sessions = await Promise.all(Array.from({ length: 100 }, () => create(session)));
    advance(30);
    const responses = await Promise.all(sessions.map((value) => heartbeat(session, value.sessionId, 1)));
    expect(responses.reduce((sum, value) => sum + value.creditedSeconds, 0)).toBe(30);
    expect(await storedStats()).toMatchObject({ total_companion_seconds: "30", point_remainder_seconds: 30 });
    expect((await pool.query("SELECT SUM(last_heartbeat_seq)::text AS n FROM companion_sessions")).rows[0].n).toBe("100");
    expect(await ledger()).toHaveLength(0);
  }, 15_000);

  it("does not block a different user when one user's stats row is locked", async () => {
    const a = await login();
    const b = await login();
    const aSession = await create(a.session);
    const bSession = await create(b.session);
    const lock = await pool.connect();
    try {
      await lock.query("BEGIN");
      await lock.query("SELECT * FROM user_companion_stats WHERE user_id=$1 FOR UPDATE", [a.session.user.id]);
      advance(30);
      const result = await heartbeat(b.session, bSession.sessionId, 1);
      expect(result.creditedSeconds).toBe(30);
    } finally { await lock.query("ROLLBACK"); lock.release(); }
    expect((await heartbeat(a.session, aSession.sessionId, 1)).creditedSeconds).toBe(30);
  });

  it.each(["offline", "unknown"] as const)("keeps %s heartbeats at zero and establishes LIVE without backfill", async (status) => {
    const { session } = await login();
    const value = await create(session, randomUUID(), authority(status));
    advance(30);
    const zero = await heartbeat(session, value.sessionId, 1, authority(status));
    expect(zero).toMatchObject({ companionActive: false, creditedSeconds: 0, earnedPoints: 0, ackSeq: 1 });
    expect((await storedStats()).presence_cursor_at).toEqual(now);
    advance(30);
    expect((await heartbeat(session, value.sessionId, 2)).creditedSeconds).toBe(0);
    advance(30);
    expect((await heartbeat(session, value.sessionId, 3)).creditedSeconds).toBe(30);
  });

  it.each(["offline", "unknown"] as const)("LIVE -> %s discards the uncertain boundary", async (status) => {
    const { session } = await login();
    const value = await create(session);
    advance(30);
    expect((await heartbeat(session, value.sessionId, 1, authority(status))).creditedSeconds).toBe(0);
    expect((await storedStats()).presence_status).toBe(status);
  });

  it("does not credit a gap over 75 seconds, then resumes from the new baseline", async () => {
    const { session } = await login();
    const value = await create(session);
    advance(76);
    expect((await heartbeat(session, value.sessionId, 1)).creditedSeconds).toBe(0);
    advance(30);
    expect((await heartbeat(session, value.sessionId, 2)).creditedSeconds).toBe(30);
  });

  it("duplicate seq neither credits again nor consumes pending user time; old/skipped seq conflict", async () => {
    const { session } = await login();
    const value = await create(session);
    advance(60);
    expect((await heartbeat(session, value.sessionId, 1)).earnedPoints).toBe(1);
    const cursor = (await storedStats()).presence_cursor_at;
    advance(30);
    const duplicate = await heartbeat(session, value.sessionId, 1);
    expect(duplicate).toMatchObject({ ackSeq: 1, creditedSeconds: 0, earnedPoints: 0 });
    expect((await storedStats()).presence_cursor_at).toEqual(cursor);
    expect(await ledger()).toHaveLength(1);
    await expect(heartbeat(session, value.sessionId, 3)).rejects.toMatchObject({ status: 409, code: "COMPANION_SEQ_CONFLICT", ackSeq: 1 });
    advance(30);
    expect((await heartbeat(session, value.sessionId, 2)).creditedSeconds).toBe(60);
    await expect(heartbeat(session, value.sessionId, 1)).rejects.toMatchObject({ status: 409, code: "COMPANION_SEQ_CONFLICT", ackSeq: 2 });
    expect(await ledger()).toHaveLength(2);
  });

  it("concurrent same-seq retries commit one credit", async () => {
    const { session } = await login();
    const value = await create(session);
    advance(60);
    const results = await Promise.all(Array.from({ length: 20 }, () => heartbeat(session, value.sessionId, 1)));
    expect(results.reduce((sum, value) => sum + value.creditedSeconds, 0)).toBe(60);
    expect(await ledger()).toHaveLength(1);
  });

  it("75 seconds earns one point and keeps remainder 15", async () => {
    const { session } = await login();
    const value = await create(session);
    advance(75);
    const result = await heartbeat(session, value.sessionId, 1);
    expect(result).toMatchObject({ earnedPoints: 1, creditedSeconds: 75 });
    expect(await storedStats()).toMatchObject({ point_remainder_seconds: 15, available_points: "1", lifetime_earned_points: "1" });
    expect((await ledger())[0]).toMatchObject({ amount: "1", balance_after: "1", reference_id: `${value.sessionId}:heartbeat:1`, rule_version: 1 });
  });

  it("45 remainder + 30 seconds earns one point; a later 75-second settlement earns two in one entry", async () => {
    const { session } = await login();
    const value = await create(session);
    advance(45);
    expect((await heartbeat(session, value.sessionId, 1)).earnedPoints).toBe(0);
    expect(await ledger()).toHaveLength(0);
    advance(30);
    expect((await heartbeat(session, value.sessionId, 2)).earnedPoints).toBe(1);
    expect((await storedStats()).point_remainder_seconds).toBe(15);
    advance(30);
    await heartbeat(session, value.sessionId, 3);
    advance(75);
    expect((await heartbeat(session, value.sessionId, 4)).earnedPoints).toBe(2);
    const entries = await ledger();
    expect(entries.map((entry) => entry.amount)).toEqual(["1", "2"]);
    expect(entries[1].balance_after).toBe("3");
    expect(await storedStats()).toMatchObject({ available_points: "3", lifetime_earned_points: "3" });
  });

  it("splits midnight seconds and assigns points by threshold completion date", async () => {
    now = new Date("2026-10-10T23:59:15+08:00");
    const { session } = await login();
    const value = await create(session);
    advance(30); // remainder 30, 23:59:45
    await heartbeat(session, value.sessionId, 1);
    advance(30); // remaining 15 seconds to midnight + 15 seconds today
    const result = await heartbeat(session, value.sessionId, 2);
    expect(result.stats).toMatchObject({ todayCompanionSeconds: 15, todayEarnedPoints: 1, totalCompanionSeconds: 60 });
    const daily = (await pool.query("SELECT companion_date::text,companion_seconds,earned_points FROM user_companion_daily ORDER BY companion_date")).rows;
    expect(daily).toEqual([
      { companion_date: "2026-10-10", companion_seconds: 45, earned_points: "0" },
      { companion_date: "2026-10-11", companion_seconds: 15, earned_points: "1" },
    ]);
  });

  it("downgrades expired authority inside the transaction and accepts failed listener as UNKNOWN", async () => {
    const { session } = await login();
    const value = await create(session);
    const expired = { ...authority(), validUntil: new Date(+now + 30_000).toISOString() };
    advance(30);
    expect(await heartbeat(session, value.sessionId, 1, expired)).toMatchObject({ liveStatus: "unknown", creditedSeconds: 0 });
    advance(30);
    expect(await heartbeat(session, value.sessionId, 2, null)).toMatchObject({ liveStatus: "unknown", creditedSeconds: 0 });
    advance(30);
    expect((await heartbeat(session, value.sessionId, 3)).creditedSeconds).toBe(0);
  });

  it("ledger duplicate rolls back stats, daily, cursor, and session seq", async () => {
    const { session } = await login();
    const value = await create(session);
    await pool.query("INSERT INTO companion_points_ledger(user_id,amount,type,source,reference_id,rule_version,balance_after) VALUES($1,1,'earn','companion',$2,1,1)", [session.user.id, `${value.sessionId}:heartbeat:1`]);
    advance(60);
    await expect(heartbeat(session, value.sessionId, 1)).rejects.toMatchObject({ code: "23505" });
    expect((await pool.query("SELECT * FROM user_companion_live_sessions")).rows).toHaveLength(0);
    expect(await storedStats()).toMatchObject({ total_companion_seconds: "0", presence_cursor_at: t0, available_points: "0" });
    expect((await pool.query("SELECT last_heartbeat_seq FROM companion_sessions")).rows[0].last_heartbeat_seq).toBe("0");
    expect((await pool.query("SELECT * FROM user_companion_daily")).rows).toHaveLength(0);
  });

  it("rechecks authority expiry after waiting for the user's database row lock", async () => {
    const { session } = await login();
    const value = await create(session);
    const snapshot = { ...authority(), validUntil: new Date(+now + 30_000).toISOString() };
    const lock = await pool.connect();
    try {
      await lock.query("BEGIN");
      await lock.query("SELECT * FROM user_companion_stats WHERE user_id=$1 FOR UPDATE", [session.user.id]);
      const pending = heartbeat(session, value.sessionId, 1, snapshot);
      advance(30);
      await lock.query("COMMIT");
      expect(await pending).toMatchObject({ liveStatus: "unknown", creditedSeconds: 0, ackSeq: 1 });
    } finally { await lock.query("ROLLBACK"); lock.release(); }
  });

  it("unsafe API totals fail before COMMIT and roll back settlement", async () => {
    const { session } = await login();
    const value = await create(session);
    await pool.query("UPDATE user_companion_stats SET total_companion_seconds=9007199254740990 WHERE user_id=$1", [session.user.id]);
    advance(30);
    await expect(heartbeat(session, value.sessionId, 1)).rejects.toThrow("安全整数");
    expect((await storedStats()).total_companion_seconds).toBe("9007199254740990");
    expect((await pool.query("SELECT last_heartbeat_seq FROM companion_sessions")).rows[0].last_heartbeat_seq).toBe("0");
  });

  it("ends idempotently without tail credit and rejects subsequent heartbeat", async () => {
    const { session } = await login();
    const value = await create(session);
    advance(30);
    await heartbeat(session, value.sessionId, 1);
    advance(10);
    const ended = await repository.endSession(session, value.sessionId);
    advance(10);
    expect(await repository.endSession(session, value.sessionId)).toEqual(ended);
    expect((await storedStats()).total_companion_seconds).toBe("30");
    await expect(heartbeat(session, value.sessionId, 2)).rejects.toMatchObject({ status: 409, code: "COMPANION_SESSION_ENDED" });
  });

  it("keeps independent lifetime/available balances and account deletion cascades all accounting", async () => {
    const { session } = await login();
    const value = await create(session);
    await pool.query("UPDATE user_companion_stats SET lifetime_earned_points=10,available_points=3 WHERE user_id=$1", [session.user.id]);
    advance(60);
    const result = await heartbeat(session, value.sessionId, 1);
    expect(result.stats).toMatchObject({ lifetimeEarnedPoints: 11, availablePoints: 4 });
    expect((await ledger())[0].balance_after).toBe("4");
    await accounts.deleteAccount(session);
    for (const table of ["user_companion_stats", "user_companion_daily", "companion_sessions", "companion_points_ledger", "user_companion_live_sessions"]) {
      expect((await pool.query(`SELECT * FROM ${table}`)).rows).toHaveLength(0);
    }
  });

  it.each(["ban", "delete", "revoke"] as const)("coordinates a %s lifecycle race and leaves no orphan accounting", async (action) => {
    const { session } = await login();
    const value = await create(session);
    advance(60);
    const lifecycle = await pool.connect();
    let pending: Promise<unknown> | undefined;
    try {
      await lifecycle.query("BEGIN");
      await lifecycle.query("SELECT pg_advisory_xact_lock(731126,11)");
      pending = heartbeat(session, value.sessionId, 1).then(() => "unexpected success", (error) => error);
      if (action === "ban") await lifecycle.query("UPDATE auth_users SET banned=TRUE WHERE id=$1", [session.user.id]);
      else if (action === "delete") await lifecycle.query("DELETE FROM auth_users WHERE id=$1", [session.user.id]);
      else await lifecycle.query('DELETE FROM auth_sessions WHERE "userId"=$1', [session.user.id]);
      await lifecycle.query("COMMIT");
      expect(await pending).toMatchObject({ status: 401 });
    } finally { await lifecycle.query("ROLLBACK"); lifecycle.release(); }
    expect(await ledger()).toHaveLength(0);
    if (action === "delete") {
      expect((await pool.query("SELECT * FROM user_companion_stats")).rows).toHaveLength(0);
      expect((await pool.query("SELECT * FROM companion_sessions")).rows).toHaveLength(0);
    } else expect((await storedStats()).total_companion_seconds).toBe("0");
  });
});

describe("companion authenticated Route Handlers", () => {
  it("returns anonymous stats without writes; all anonymous POSTs are 401", async () => {
    const response = await statsRoute.GET(request(`${base}/stats`));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ user: null, stats: null, broadcast: null });
    expect((await createRoute.POST(request(`${base}/sessions`, { creationKey: randomUUID() }))).status).toBe(401);
    const id = randomUUID();
    expect((await heartbeatRoute.POST(request(`${base}/sessions/${id}/heartbeat`, { seq: 1 }), context(id))).status).toBe(401);
    expect((await endRoute.POST(request(`${base}/sessions/${id}/end`, {}), context(id))).status).toBe(401);
    expect((await pool.query("SELECT * FROM user_companion_stats")).rows).toHaveLength(0);
  });

  it("uses existing avatar/name/display honor; reading an unused account creates no companion rows", async () => {
    const user = await login();
    await pool.query("UPDATE auth_users SET name='牛崽',image='/api/account/avatar/example' WHERE id=$1", [user.session.user.id]);
    await pool.query("INSERT INTO user_honor_display(user_id,honor_id,slot) VALUES($1,'first_resident',1)", [user.session.user.id]);
    const response = await statsRoute.GET(request(`${base}/stats`, undefined, user.cookie));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ user: { id: user.session.user.id, name: "牛崽", avatarUrl: "/api/account/avatar/example", honor: { id: "first_resident" } },
      stats: { todayCompanionSeconds: 0, totalCompanionSeconds: 0, todayEarnedPoints: 0, lifetimeEarnedPoints: 0, availablePoints: 0 } });
    expect((await pool.query("SELECT * FROM user_companion_stats")).rows).toHaveLength(0);
    expect((await pool.query("SELECT * FROM companion_sessions")).rows).toHaveLength(0);
  });

  it("serves create, heartbeat, seq conflicts and end with private no-store", async () => {
    const user = await login();
    const key = randomUUID();
    const response = await createRoute.POST(request(`${base}/sessions`, { creationKey: key }, user.cookie));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const created = await response.json();
    advance(30);
    listener.value = authority();
    const beat = await heartbeatRoute.POST(request(`${base}/sessions/${created.sessionId}/heartbeat`, { seq: 1 }, user.cookie), context(created.sessionId));
    expect(beat.headers.get("cache-control")).toBe("private, no-store");
    expect(await beat.json()).toMatchObject({ ackSeq: 1, creditedSeconds: 30, liveStatus: "live" });
    const conflict = await heartbeatRoute.POST(request(`${base}/sessions/${created.sessionId}/heartbeat`, { seq: 3 }, user.cookie), context(created.sessionId));
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ code: "COMPANION_SEQ_CONFLICT", ackSeq: 1 });
    const end = await endRoute.POST(request(`${base}/sessions/${created.sessionId}/end`, {}, user.cookie), context(created.sessionId));
    expect(end.status).toBe(200);
    expect(end.headers.get("cache-control")).toBe("private, no-store");
  });

  it("listener unavailable still accepts heartbeats conservatively as UNKNOWN", async () => {
    const user = await login();
    const value = await create(user.session);
    listener.value = null;
    advance(30);
    const response = await heartbeatRoute.POST(request(`${base}/sessions/${value.sessionId}/heartbeat`, { seq: 1 }, user.cookie), context(value.sessionId));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ liveStatus: "unknown", companionActive: false, creditedSeconds: 0, earnedPoints: 0, ackSeq: 1 });
  });

  it("creates an UNKNOWN baseline on listener failure and retries an ended creation without reopening it", async () => {
    const user = await login();
    listener.value = null;
    const key = randomUUID();
    const response = await createRoute.POST(request(`${base}/sessions`, { creationKey: key }, user.cookie));
    expect(response.status).toBe(200);
    const value = await response.json();
    expect(value).toMatchObject({ liveStatus: "unknown", companionActive: false });
    expect((await storedStats()).presence_status).toBe("unknown");
    await repository.endSession(user.session, value.sessionId);
    advance(76);
    listener.value = authority();
    const retried = await createRoute.POST(request(`${base}/sessions`, { creationKey: key }, user.cookie));
    expect(await retried.json()).toMatchObject({ sessionId: value.sessionId, companionActive: false, endedAt: t0.toISOString() });
    expect((await storedStats()).presence_cursor_at).toEqual(t0);
  });

  it("rejects foreign ownership, strict-body money/time fields, Origin, content type, size, and invalid IDs", async () => {
    const user = await login();
    const other = await login();
    const value = await create(user.session);
    for (const suffix of ["heartbeat", "end"]) {
      const body = suffix === "heartbeat" ? { seq: 1 } : {};
      const req = request(`${base}/sessions/${value.sessionId}/${suffix}`, body, other.cookie);
      const result = suffix === "heartbeat" ? await heartbeatRoute.POST(req, context(value.sessionId)) : await endRoute.POST(req, context(value.sessionId));
      expect(result.status).toBe(404);
    }
    for (const field of ["addSeconds", "watchedSeconds", "points", "isLive", "userId", "room_id"]) {
      expect((await heartbeatRoute.POST(request(`${base}/sessions/${value.sessionId}/heartbeat`, { seq: 1, [field]: 30 }, user.cookie), context(value.sessionId))).status).toBe(400);
    }
    const foreign = request(`${base}/sessions`, { creationKey: randomUUID() }, user.cookie);
    foreign.headers.set("origin", "https://foreign.example");
    expect((await createRoute.POST(foreign)).status).toBe(403);
    foreign.headers.delete("origin");
    expect((await createRoute.POST(foreign)).status).toBe(403);
    const text = request(`${base}/sessions`, { creationKey: randomUUID() }, user.cookie);
    text.headers.set("content-type", "text/plain");
    expect((await createRoute.POST(text)).status).toBe(415);
    expect((await createRoute.POST(request(`${base}/sessions`, { creationKey: "x".repeat(2000) }, user.cookie))).status).toBe(413);
    expect((await createRoute.POST(request(`${base}/sessions`, { creationKey: randomUUID(), roomId: "other" }, user.cookie))).status).toBe(400);
    expect((await heartbeatRoute.POST(request(`${base}/sessions/bad/heartbeat`, { seq: 1 }, user.cookie), context("bad"))).status).toBe(400);
    expect((await storedStats()).total_companion_seconds).toBe("0");
  });
});

async function fundedStoreUser(balance = 8280) {
  const value = await login();
  await storeRepo.userState(value.session);
  await pool.query("UPDATE user_companion_stats SET available_points=$2,lifetime_earned_points=$2 WHERE user_id=$1", [value.session.user.id, balance]);
  return value;
}
describe("companion store PostgreSQL transactions and HTTP authorization", () => {
  it.each(["idle-and-work", "idle-only", "work-only", "new-active"])("reads %s catalogs as active/sleep in public and Manage APIs without rewriting files or changing purchases/selection", async (format) => {
    const { cookie: adminCookie } = await loginAdmin();
    const idle = "/companion/cow/idle.png?v=3";
    const work = "/companion/cow/active.png?v=3";
    const legacyAssets = { store: defaultCompanion.assets.store, sleep: defaultCompanion.assets.sleep,
      ...(format === "work-only" ? {} : { idle }),
      ...(format === "idle-only" ? {} : { work }),
      ...(format === "new-active" ? { active: work } : {}),
    };
    const expectedAssets = { ...defaultCompanion.assets, active: work };
    await atomicJsonWrite(join(catalogDirectory, "catalog.json"), [
      { ...defaultCompanion, assets: legacyAssets }, { ...storeProduct, assets: legacyAssets },
    ]);
    const publicState = await (await storeRoute.GET(request(`${base}/store`))).json();
    for (const product of publicState.products) expect(product.assets).toEqual(expectedAssets);
    const managedResponse = await manageStoreRoute.GET(request("/api/manage/companions", undefined, adminCookie));
    expect(managedResponse.status, await managedResponse.clone().text()).toBe(200);
    const managed = await managedResponse.json();
    expect(managed.products[1].assets).toEqual(expectedAssets);
    const { cookie } = await fundedStoreUser();
    const purchased = await purchaseRoute.POST(request(`${base}/store/purchase`, { companionId: "pajama" }, cookie));
    expect(purchased.status).toBe(200);
    const equipped = await equipRoute.POST(request(`${base}/store/equip`, { companionId: "pajama" }, cookie));
    expect(equipped.status).toBe(200);
    expect((await equipped.json()).selectedCompanion.assets).toEqual(expectedAssets);
    expect(JSON.parse(await readFile(join(catalogDirectory, "catalog.json"), "utf8"))[1].assets).toEqual(legacyAssets);
    const rejected = await manageStoreRoute.POST(request("/api/manage/companions", { action: "product", originalId: "pajama",
      revision: managed.revision, product: { ...storeProduct, assets: legacyAssets } }, adminCookie));
    expect(rejected.status).toBe(400);
  });
  it.each(["idle", "work"])("rejects legacy %s as a new upload purpose", async (key) => {
    const { cookie: adminCookie } = await loginAdmin();
    const upload = await import("@/app/api/manage/companions/assets/route");
    const bytes = await readFile("public/companion/cow/idle.png");
    const form = new FormData(); form.set("companionId", "pajama"); form.set("key", key);
    form.set("file", new File([new Uint8Array(bytes)], "image.png", { type: "image/png" }));
    const result = await upload.POST(new NextRequest(`${origin}/api/manage/companions/assets`, { method: "POST", headers: { origin, cookie: adminCookie }, body: form }));
    expect(result.status).toBe(400);
  });
  it("purchases at server price, writes accounting metadata and ownership, exposes mine and keeps selection separate", async () => {
    const { cookie, session } = await fundedStoreUser();
    const response = await purchaseRoute.POST(request(`${base}/store/purchase`, { companionId: "pajama" }, cookie));
    expect(response.status, await response.clone().text()).toBe(200);
    const state = await response.json();
    expect(state.balance).toBe(7080);
    expect(state.ownership).toContainEqual(expect.objectContaining({ companionId: "pajama", pricePaid: 1200, acquisitionType: "purchase" }));
    expect(state.selectedCompanionId).toBe("default");
    const rows = await ledger();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ amount: "-1200", type: "spend", source: "companion_purchase", balance_after: "7080", metadata: { companion_id: "pajama", companion_name: "睡衣牛崽", price: 1200 } });
    const equipped = await equipRoute.POST(request(`${base}/store/equip`, { companionId: "pajama" }, cookie));
    expect(equipped.status).toBe(200);
    expect((await equipped.json()).selectedCompanionId).toBe("pajama");
    expect((await storeState(session)).selectedCompanionId).toBe("pajama");
    const records = await storeRepo.purchaseRecords(1);
    expect(records.records[0]).toMatchObject({ user_id: session.user.id, companion_id: "pajama", price_paid: 1200 });
  });
  it("insufficient points leaves balance, ownership and ledger unchanged", async () => {
    const { cookie } = await fundedStoreUser(1199);
    const response = await purchaseRoute.POST(request(`${base}/store/purchase`, { companionId: "pajama" }, cookie));
    expect(response.status).toBe(409);
    expect((await storedStats()).available_points).toBe("1199");
    expect(await ledger()).toHaveLength(0);
    expect((await pool.query("SELECT * FROM user_companion_ownership WHERE companion_id='pajama'")).rows).toHaveLength(0);
  });
  it("duplicate concurrent purchases and network retries debit exactly once, even after archival", async () => {
    const { session } = await fundedStoreUser();
    const responses = await Promise.all(Array.from({ length: 6 }, () => storeRepo.purchase(session, "pajama")));
    expect(responses.filter((r) => !r.alreadyOwned)).toHaveLength(1);
    expect((await storedStats()).available_points).toBe("7080");
    expect(await ledger()).toHaveLength(1);
    await atomicJsonWrite(join(catalogDirectory, "catalog.json"), [defaultCompanion, { ...storeProduct, status: "archived" }]);
    expect((await storeRepo.purchase(session, "pajama")).alreadyOwned).toBe(true);
    expect((await storedStats()).available_points).toBe("7080");
  });
  it.each(["user_companion_ownership", "companion_points_ledger"])("rolls back points and all asset/accounting writes when %s fails", async (table) => {
    const { session } = await fundedStoreUser();
    await pool.query(`CREATE OR REPLACE FUNCTION store_test_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected write failure'; END $$;
      CREATE TRIGGER store_test_failure BEFORE INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION store_test_failure()`);
    try {
      await expect(storeRepo.purchase(session, "pajama")).rejects.toThrow("injected write failure");
      expect((await storedStats()).available_points).toBe("8280");
      expect(await ledger()).toHaveLength(0);
      expect((await pool.query("SELECT * FROM user_companion_ownership WHERE companion_id='pajama'")).rows).toHaveLength(0);
    } finally { await pool.query(`DROP TRIGGER store_test_failure ON ${table}; DROP FUNCTION store_test_failure()`); }
  });
  it("archived owned products remain visible and equippable, while unowned or draft products cannot equip", async () => {
    const { session } = await fundedStoreUser();
    await expect(storeRepo.equip(session, "pajama")).rejects.toThrow("先拥有");
    await storeRepo.purchase(session, "pajama");
    await atomicJsonWrite(join(catalogDirectory, "catalog.json"), [defaultCompanion, { ...storeProduct, status: "archived" }]);
    await storeRepo.equip(session, "pajama");
    const state = await storeState(session);
    expect(state.products.find((p) => p.id === "pajama")?.status).toBe("archived");
    expect(state.selectedCompanionId).toBe("pajama");
    expect((await storeState(null)).products.some((p) => p.id === "pajama")).toBe(false);
    await atomicJsonWrite(join(catalogDirectory, "catalog.json"), [defaultCompanion, { ...storeProduct, status: "draft" }]);
    await expect(storeRepo.equip(session, "pajama")).rejects.toThrow("不可用");
  });
  it("creates default ownership for new users; missing selection and corrupt catalog fall back to default", async () => {
    const { session } = await fundedStoreUser();
    expect((await storeState(session)).ownership.some((o) => o.companionId === "default")).toBe(true);
    await pool.query("UPDATE user_companion_stats SET selected_companion_id='missing' WHERE user_id=$1", [session.user.id]);
    expect((await storeState(session)).selectedCompanionId).toBe("default");
    await atomicJsonWrite(join(catalogDirectory, "catalog.json"), "bad catalog");
    const state = await storeState(session);
    expect(state.catalogUnavailable).toBe(true);
    expect(state.selectedCompanion.assets).toEqual(defaultCompanion.assets);
    expect(state.selectedCompanionId).toBe("default");
    await expect(storeRepo.purchase(session, "pajama")).rejects.toThrow();
    expect((await storedStats()).available_points).toBe("8280");
  });
  it.each(["draft", "archived", "future", "expired", "disabled-category"])("rejects %s at purchase time", async (status) => {
    const { session } = await fundedStoreUser();
    const product = { ...storeProduct, ...(status === "draft" || status === "archived" ? { status } : {}),
      ...(status === "future" ? { availableFrom: "2099-01-01T00:00:00Z" } : {}),
      ...(status === "expired" ? { availableUntil: "2000-01-01T00:00:00Z" } : {}),
      ...(status === "disabled-category" ? { category: "limited" } : {}) };
    if (status === "disabled-category") await atomicJsonWrite(join(catalogDirectory, "categories.json"), [
      { id: "daily", name: "日常", sortOrder: 10, enabled: true }, { id: "limited", name: "限定", sortOrder: 20, enabled: false }]);
    await atomicJsonWrite(join(catalogDirectory, "catalog.json"), [defaultCompanion, product]);
    await expect(storeRepo.purchase(session, "pajama")).rejects.toThrow("暂不可购买");
    expect((await storedStats()).available_points).toBe("8280");
  });
  it("anonymous browsing is allowed; purchase, equip and non-admin writes reject before mutation", async () => {
    expect((await storeRoute.GET(request(`${base}/store`))).status).toBe(200);
    expect((await purchaseRoute.POST(request(`${base}/store/purchase`, { companionId: "pajama" }))).status).toBe(401);
    expect((await equipRoute.POST(request(`${base}/store/equip`, { companionId: "default" }))).status).toBe(401);
    const { cookie } = await login();
    const catalog = await readCatalog();
    const upload = await import("@/app/api/manage/companions/assets/route");
    for (const deniedCookie of ["", cookie]) {
      expect((await manageStoreRoute.POST(request("/api/manage/companions", { action: "product" }, deniedCookie))).status).toBe(403);
      expect((await manageStoreRoute.GET(request("/api/manage/companions", undefined, deniedCookie))).status).toBe(403);
      expect((await upload.POST(request("/api/manage/companions/assets", {}, deniedCookie))).status).toBe(403);
    }
    expect((await readCatalog()).revision).toBe(catalog.revision);
  });
  it("rejects client prices and foreign origins and invalid sessions", async () => {
    const { cookie, session } = await fundedStoreUser();
    expect((await purchaseRoute.POST(request(`${base}/store/purchase`, { companionId: "pajama", price: 0 }, cookie))).status).toBe(400);
    const foreign = request(`${base}/store/purchase`, { companionId: "pajama" }, cookie); foreign.headers.set("origin", "https://evil.example");
    expect((await purchaseRoute.POST(foreign)).status).toBe(403);
    await pool.query('UPDATE auth_sessions SET "expiresAt"=NOW()-INTERVAL \'1 hour\' WHERE id=$1', [session.session.id]);
    await expect(storeRepo.purchase(session, "pajama")).rejects.toThrow("登录已失效");
    expect((await storedStats()).available_points).toBe("8280");
  });
  it.each(["store", "active", "sleep"] as const)("Manage cannot publish without %s", async (key) => {
    const { cookie: adminCookie } = await loginAdmin();
    const catalog = await readCatalog();
    const response = await manageStoreRoute.POST(request("/api/manage/companions", { action: "product", originalId: "pajama", revision: catalog.revision,
      product: { ...storeProduct, assets: { ...storeProduct.assets, [key]: "" } } }, adminCookie));
    expect(response.status).toBe(400);
    expect((await readCatalog()).revision).toBe(catalog.revision);
  });
  it("Manage locks published ids, forbids default archive/deletion, supports category disable and preserves revisions", async () => {
    const { cookie: adminCookie } = await loginAdmin();
    let catalog = await readCatalog();
    const renamed = await manageStoreRoute.POST(request("/api/manage/companions", { action: "product", originalId: "pajama", revision: catalog.revision, product: { ...storeProduct, id: "renamed" } }, adminCookie));
    expect(renamed.status).toBe(400);
    expect((await renamed.json()).error).toContain("ID");
    const archive = await manageStoreRoute.POST(request("/api/manage/companions", { action: "product", originalId: "default", revision: catalog.revision, product: { ...defaultCompanion, status: "archived" } }, adminCookie));
    expect(archive.status).toBe(400);
    expect((await manageStoreRoute.POST(request("/api/manage/companions", { action: "delete", companionId: "default" }, adminCookie))).status).toBe(400);
    const category = catalog.categories.find((c) => c.id === "daily")!;
    const disabled = await manageStoreRoute.POST(request("/api/manage/companions", { action: "category", originalId: category.id, category: { ...category, enabled: false }, revision: catalog.revision }, adminCookie));
    expect(disabled.status).toBe(200);
    expect((await storeState(null)).products.some((p) => p.id === "default")).toBe(true);
    catalog = await readCatalog();
    expect(catalog.categories.find((c) => c.id === "daily")?.enabled).toBe(false);
    await pool.query("SELECT 1");
  });
});

it("Manage uploads three persistent images, publishes a draft, replaces hash assets and serves immutable raster bytes", async () => {
  const { cookie: adminCookie } = await loginAdmin();
  const adminAssets = await import("@/app/api/manage/companions/assets/route");
  const imageRoute = await import("@/app/api/companion-assets/[id]/[file]/route");
  const draft = { ...storeProduct, id: "winter", status: "draft", publishedOnce: false, assets: { store: "", active: "", sleep: "" } };
  let catalog = await readCatalog();
  expect((await manageStoreRoute.POST(request("/api/manage/companions", { action: "product", originalId: null, product: draft, revision: catalog.revision }, adminCookie))).status).toBe(200);
  const assets = { ...draft.assets };
  for (const key of ["store", "active", "sleep"] as const) {
    const bytes = await readFile(`public/companion/cow/${key === "store" ? "idle" : key}.png`);
    const form = new FormData(); form.set("companionId", draft.id); form.set("key", key); form.set("file", new File([new Uint8Array(bytes)], `${key}.png`, { type: "image/png" }));
    const response = await adminAssets.POST(new NextRequest(`${origin}/api/manage/companions/assets`, { method: "POST", headers: { origin, cookie: adminCookie }, body: form }));
    expect(response.status, await response.clone().text()).toBe(200);
    assets[key] = (await response.json()).url;
  }
  catalog = await readCatalog();
  const published = { ...draft, status: "published", assets };
  expect((await manageStoreRoute.POST(request("/api/manage/companions", { action: "product", originalId: draft.id, product: published, revision: catalog.revision }, adminCookie))).status).toBe(200);
  expect((await readCatalog()).products.find((p) => p.id === draft.id)?.publishedOnce).toBe(true);
  expect((await storeState(null)).products.some((p) => p.id === draft.id)).toBe(true);
  const [, , , id, file] = assets.store.split("/");
  const image = await imageRoute.GET(new Request(origin + assets.store), { params: Promise.resolve({ id, file }) });
  expect(image.status).toBe(200);
  expect(image.headers.get("content-type")).toBe("image/webp");
  expect(image.headers.get("cache-control")).toContain("immutable");
  expect((await image.arrayBuffer()).byteLength).toBeGreaterThan(100);
  const traversal = await imageRoute.GET(new Request(origin), { params: Promise.resolve({ id: "..", file: "script.php" }) });
  expect(traversal.status).toBe(404);
  catalog = await readCatalog();
  expect((await manageStoreRoute.POST(request("/api/manage/companions", { action: "product", originalId: draft.id, product: { ...published, id: "renamed", status: "archived" }, revision: catalog.revision }, adminCookie))).status).toBe(400);
});
