import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { randomBytes, randomUUID } from "node:crypto";
import EmbeddedPostgres from "embedded-postgres";
import { NextRequest } from "next/server";
import type { Pool } from "pg";
import type { DanmuRoomLiveStatus } from "@/lib/danmu/types";
import { getShanghaiDateString } from "@/lib/account-checkin-time";

const listener = vi.hoisted(() => ({ value: null as DanmuRoomLiveStatus | null }));
const admin = vi.hoisted(() => ({ value: null as { email: string } | null }));

vi.mock("@/lib/companion/live-status", async (original) => ({
  ...await original<typeof import("@/lib/companion/live-status")>(),
  getCompanionLiveAuthority: async () => listener.value,
}));
vi.mock("@/lib/comment-admin", () => ({
  getCommentAdminIdentity: async () => admin.value,
}));

let postgres: EmbeddedPostgres;
let pool: Pool;
let directory: string;
let userId: string;
let secondUserId: string;
let firstHash: string;
let anonymousHash: string;
const liveSessionId = randomUUID();
const today = getShanghaiDateString();

async function createUser(email: string, createdAtSql: string, params: unknown[]) {
  const id = randomBytes(32).toString("hex");
  const interactionHash = randomBytes(32).toString("hex");
  await pool.query("INSERT INTO auth_identity_ids(id) VALUES($1)", [id]);
  await pool.query(
    `INSERT INTO auth_users(id,name,email,"emailVerified","interactionHash","createdAt","updatedAt")
     VALUES($1,$2,$3,TRUE,$4,${createdAtSql},${createdAtSql})`,
    [id, email.split("@")[0], email, interactionHash, ...params],
  );
  return { id, interactionHash };
}

beforeAll(async () => {
  const socket = createServer();
  await new Promise<void>((resolve, reject) => {
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", resolve);
  });
  const port = (socket.address() as { port: number }).port;
  await new Promise<void>((resolve) => socket.close(() => resolve()));
  directory = await mkdtemp(join(tmpdir(), "niuren-analytics-"));
  postgres = new EmbeddedPostgres({
    databaseDir: await mkdtemp(join(tmpdir(), "niuren-analytics-db-")),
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
  vi.stubEnv("VOICE_ENABLED", "true");
  vi.stubEnv("DATABASE_URL", `postgresql://postgres:test-only-password@127.0.0.1:${port}/postgres`);
  vi.stubEnv("DATABASE_SSL", "false");
  vi.stubEnv("BETTER_AUTH_SECRET", "integration-only-analytics-auth-secret-2026");
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
  vi.stubEnv("RATING_COOKIE_SECRET", "integration-only-analytics-rating-secret-2026");
  vi.stubEnv("COMPANION_DATA_DIR", directory);
  const database = await import("@/lib/database");
  pool = database.getDatabasePool()!;
  pool.on("error", () => {});
  for (const file of (await readdir("deploy/postgres")).filter((name) => name.endsWith(".sql")).sort()) {
    await pool.query(await readFile(join("deploy/postgres", file), "utf8"));
  }

  const first = await createUser("admin@example.com", `($5::date)::timestamp AT TIME ZONE 'Asia/Shanghai'`, [today]);
  userId = first.id;
  firstHash = first.interactionHash;
  const second = await createUser("guest@example.com", `(($5::date)::timestamp AT TIME ZONE 'Asia/Shanghai') - interval '1 second'`, [today]);
  secondUserId = second.id;
  // The second account is used for the paused companion state; its anonymous interaction
  // identity is separate from the account identity.
  anonymousHash = randomBytes(32).toString("hex");
  await pool.query("INSERT INTO interaction_identities(id,kind) VALUES($1,'anonymous')", [anonymousHash]);

  // A third account is old enough to be outside today's registration count.
  await createUser("old@example.com", `(($5::date - 3)::timestamp AT TIME ZONE 'Asia/Shanghai')`, [today]);

  await pool.query(
    `UPDATE auth_users SET "locationProvince"='上海市',"locationCity"='上海市',"locationUpdatedAt"=clock_timestamp()
     WHERE id=$1`,
    [userId],
  );

  await pool.query(
    `INSERT INTO auth_sessions(id,"expiresAt",token,"createdAt","updatedAt","userId")
     VALUES($1,clock_timestamp()+interval '30 days',$2,clock_timestamp(),clock_timestamp(),$3)`,
    [randomUUID(), randomBytes(24).toString("hex"), userId],
  );

  const liveAuthority = (): DanmuRoomLiveStatus => ({
    roomId: randomUUID(),
    externalRoomId: "116864",
    status: "live",
    observedAt: new Date(Date.now() - 1_000).toISOString(),
    validUntil: new Date(Date.now() + 120_000).toISOString(),
    liveStartedAt: new Date(Date.now() - 3_600_000).toISOString(),
    liveSessionId,
    source: "m.huya.com:HNF_GLOBAL_INIT",
  });
  listener.value = liveAuthority();

  await pool.query(
    `INSERT INTO user_companion_stats
       (user_id,total_companion_seconds,point_remainder_seconds,lifetime_earned_points,available_points,
        presence_cursor_at,presence_status,presence_live_session_id,presence_authority_observed_at,selected_companion_id)
     VALUES
       ($1,120,0,2,2,clock_timestamp()-interval '10 seconds','live',$3,clock_timestamp()-interval '1 second','default'),
       ($2,60,0,1,1,clock_timestamp()-interval '10 seconds','offline',NULL,clock_timestamp()-interval '1 second','default')`,
    [userId, secondUserId, liveSessionId],
  );
  await pool.query(
    `INSERT INTO companion_sessions(id,user_id,room_id,creation_key,last_heartbeat_at,last_heartbeat_seq,created_at)
     VALUES
       ($1,$2,'116864',$3,clock_timestamp()-interval '10 seconds',3,clock_timestamp()),
       ($4,$5,'116864',$6,clock_timestamp()-interval '10 seconds',2,clock_timestamp()),
       ($7,$5,'116864',$8,clock_timestamp()-interval '100 seconds',1,clock_timestamp())`,
    [randomUUID(), userId, randomUUID(), randomUUID(), secondUserId, randomUUID(), randomUUID(), randomUUID()],
  );
  await pool.query(
    `INSERT INTO user_companion_live_sessions(user_id,live_session_id,room_id,companion_seconds,updated_at)
     VALUES($1,$2,'116864',120,clock_timestamp()-interval '10 seconds')`,
    [userId, liveSessionId],
  );
  await pool.query(
    `INSERT INTO user_companion_daily(user_id,companion_date,companion_seconds,earned_points)
     VALUES($1,$3::date,120,2),($2,$3::date,60,1)`,
    [userId, secondUserId, today],
  );
  await pool.query(
    `INSERT INTO companion_points_ledger(user_id,amount,type,source,reference_id,rule_version,balance_after,created_at)
     VALUES
       ($1,2,'earn','companion','analytics:1',1,2,clock_timestamp()-interval '30 seconds'),
       ($1,-100,'spend','companion_purchase','pajama',1,2,clock_timestamp()-interval '10 minutes'),
       ($2,1,'earn','companion','analytics:1',1,1,clock_timestamp()-interval '5 minutes')`,
    [userId, secondUserId],
  );
  await pool.query(
    `INSERT INTO user_companion_ownership(user_id,companion_id,acquisition_type,price_paid,acquired_at)
     VALUES($1,'default','default',0,clock_timestamp()-interval '10 days'),
            ($1,'pajama','purchase',100,clock_timestamp()-interval '10 minutes'),
            ($2,'default','default',0,clock_timestamp()-interval '10 days')`,
    [userId, secondUserId],
  );

  await pool.query(
    `INSERT INTO user_checkins(user_id,checkin_date,source)
     VALUES($1,$3::date,'manual'),($2,($3::date - 1),'manual')`,
    [userId, secondUserId, today],
  );

  await pool.query(
    `INSERT INTO event_ratings(event_id,device_id_hash,score,updated_at)
     VALUES('event_demo_001',$1,5,clock_timestamp()),('event_demo_002',$2,4,clock_timestamp())`,
    [firstHash, anonymousHash],
  );
  await pool.query(
    `INSERT INTO event_comments(event_id,device_id_hash,content,status)
     VALUES('event_demo_001',$1,'测试留言内容','approved')`,
    [firstHash],
  );
  const note = await pool.query<{ id: string }>(
    `INSERT INTO niuren_notes(device_id_hash,nickname,content,status)
     VALUES($1,'测试牛崽','这是一条测试便利贴','approved') RETURNING id`,
    [firstHash],
  );
  await pool.query(
    `INSERT INTO niuren_note_likes(note_id,device_id_hash) VALUES($1,$2),($1,$3)`,
    [note.rows[0].id, firstHash, anonymousHash],
  );
  await pool.query(
    `INSERT INTO playoff_match_predictions(user_id,tournament_id,match_key,winner_team_id)
     VALUES($1,'champions-shanghai-2026','GF','nrg')`,
    [userId],
  );
  await pool.query(
    `INSERT INTO user_event_scores(tournament_id,user_id,group_score,quarterfinal_score,semifinal_score,final_score,total_score,coin_tier,last_calculated_at)
     VALUES('champions-shanghai-2026',$1,0,0,0,1,1,'bronze',clock_timestamp())`,
    [userId],
  );

  const announcement = randomUUID();
  await pool.query(
    `INSERT INTO announcements(id,title,content,audience,is_active,require_acknowledgement)
     VALUES($1,'测试公告','公告内容','authenticated',TRUE,TRUE)`,
    [announcement],
  );
  await pool.query(
    `INSERT INTO announcement_acknowledgements(announcement_id,user_id,version)
     VALUES($1,$2,1)`,
    [announcement, userId],
  );

  await pool.query(
    `INSERT INTO voice_sessions(id,code,guild_id,kook_channel_id,status,name,limit_amount,member_count)
     VALUES($1,'100','guild',$2,'ACTIVE','测试频道',8,2)`,
    [randomUUID(), `channel-${randomUUID()}`],
  );

  await pool.query(
    `INSERT INTO site_visitors(device_id_hash,first_seen_at)
     VALUES($1,clock_timestamp()),($2,clock_timestamp()-interval '2 days')`,
    [randomBytes(32).toString("hex"), randomBytes(32).toString("hex")],
  );
  await pool.query("UPDATE site_visitor_stats SET visitor_count=2 WHERE singleton_id=1");
}, 120_000);

afterAll(async () => {
  try {
    await pool?.end().catch(() => {});
  } finally {
    global.niurenDatabasePool = undefined;
    await postgres?.stop().catch(() => {});
    await rm(directory, { recursive: true, force: true }).catch(() => {});
    vi.unstubAllEnvs();
  }
});

describe("analytics snapshot", () => {
  it("uses Shanghai day boundaries and counts registration layers", async () => {
    const { readAnalyticsSnapshot } = await import("@/lib/analytics/queries");
    const snapshot = await readAnalyticsSnapshot("7d");
    expect(snapshot.today).toBe(today);
    expect(snapshot.range.dates).toHaveLength(7);
    expect(snapshot.users.total).toBe(3);
    expect(snapshot.users.today).toBe(1);
    expect(snapshot.users.yesterday).toBe(1);
    expect(snapshot.users.logins.todaySessions).toBe(1);
    expect(snapshot.users.logins.todayUsers).toBe(1);
    expect(snapshot.traffic.totalDevices).toBe(2);
    expect(snapshot.traffic.todayNew).toBe(1);
    expect(snapshot.map.locatedUsers).toBe(1);
    expect(snapshot.checkin.todayUsers).toBe(1);
    expect(snapshot.checkin.todayActions).toBe(1);
    expect(snapshot.ratings.todayUsers).toBe(2);
    expect(snapshot.ratings.accountUsers).toBe(1);
    expect(snapshot.ratings.anonymousUsers).toBe(1);
    expect(snapshot.comments.todayActions).toBe(1);
    expect(snapshot.notes.todayNotes).toBe(1);
    expect(snapshot.notes.todayLikes).toBe(2);
    expect(snapshot.predictions.participants).toBe(1);
    expect(snapshot.store.todayPurchases).toBe(1);
    expect(snapshot.store.todaySpend).toBe(100);
    expect(snapshot.announcements.todayActions).toBe(1);
    expect(snapshot.voice.activeSessions).toBe(1);
    expect(snapshot.voice.activeMembers).toBe(2);
  });

  it("keeps session, live-session, eligibility and issuance separate", async () => {
    const { readAnalyticsSnapshot, readCompanionLive } = await import("@/lib/analytics/queries");
    const snapshot = await readAnalyticsSnapshot("today");
    expect(snapshot.companion.authority.status).toBe("live");
    expect(snapshot.companion.current.activeSessions).toBe(2);
    expect(snapshot.companion.current.activeUsers).toBe(2);
    expect(snapshot.companion.current.liveSessionUsers).toBe(1);
    expect(snapshot.companion.current.eligibleUsers).toBe(1);
    expect(snapshot.companion.current.pausedUsers).toBe(1);
    expect(snapshot.companion.current.unknownUsers).toBe(0);
    expect(snapshot.companion.current.issuedUsers).toBe(1);
    expect(snapshot.companion.current.issuedPoints).toBe(2);
    expect(snapshot.companion.today.activeUsers).toBe(2);
    expect(snapshot.companion.today.seconds).toBe(180);
    expect(snapshot.companion.today.points).toBe(3);
    expect(snapshot.companion.today.issuedPoints).toBe(3);
    expect(snapshot.companion.today.capUsers).toBeNull();
    expect(snapshot.companion.current.themes).toEqual([{ id: "default", name: "牛棚牛崽", users: 2 }]);

    const live = await readCompanionLive();
    expect(live.current.eligibleUsers).toBe(1);
    expect(live.current.activeUsers).toBe(2);
  });

  it("stops counting eligibility immediately after the session ends", async () => {
    await pool.query("UPDATE companion_sessions SET ended_at=clock_timestamp() WHERE user_id=$1", [userId]);
    try {
      const { readCompanionLive } = await import("@/lib/analytics/queries");
      const live = await readCompanionLive();
      expect(live.authority.status).toBe("live");
      expect(live.current.activeUsers).toBe(1);
      expect(live.current.liveSessionUsers).toBe(0);
      expect(live.current.eligibleUsers).toBe(0);
      expect(live.current.pausedUsers).toBe(1);
    } finally {
      await pool.query("UPDATE companion_sessions SET ended_at=NULL WHERE user_id=$1", [userId]);
    }
  });

  it("does not turn an unknown live authority into zero eligible users", async () => {
    const previous = listener.value;
    listener.value = null;
    try {
      const { readCompanionLive } = await import("@/lib/analytics/queries");
      const live = await readCompanionLive();
      expect(live.authority.status).toBe("unknown");
      expect(live.current.eligibleUsers).toBeNull();
      expect(live.current.liveSessionUsers).toBeNull();
      expect(live.current.activeUsers).toBe(2);
      expect(live.warnings.join(" ")).toContain("未知");
    } finally {
      listener.value = previous;
    }
  });

  it("builds exactly the retained modules and no cross-feature unique-user total", async () => {
    const { readAnalyticsSnapshot } = await import("@/lib/analytics/queries");
    const { buildAnalyticsPayload } = await import("@/lib/analytics/cards");
    const payload = buildAnalyticsPayload(await readAnalyticsSnapshot("7d"));
    expect(payload.timezone).toBe("Asia/Shanghai");
    expect(payload.range.dates).toHaveLength(7);
    const cards = payload.groups.flatMap((group) => group.cards);
    expect(cards.map((card) => card.key).sort()).toEqual([
      "announcements", "checkin", "companion", "danmu", "event-comments", "event-ratings",
      "feature-usage", "map", "notes", "operations", "predictions", "store", "traffic", "users", "voice",
    ].sort());
    expect(payload.kpis.find((kpi) => kpi.key === "new-users")?.value).toBe(3);
    expect(payload.kpis.find((kpi) => kpi.key === "companion-eligible")?.value).toBe(1);
    expect(payload.kpis.find((kpi) => kpi.key === "checkin-users")?.value).toBe(2);
    expect(payload.kpis.find((kpi) => kpi.key === "interaction-actions")?.value).toBe(9);
    const featureCard = cards.find((card) => card.key === "feature-usage");
    expect(featureCard?.details.some((detail) => detail.label === "全站独立互动用户")).toBe(true);
    expect(featureCard?.details.some((detail) => detail.label === "全站独立互动用户" && detail.value !== "不做汇总")).toBe(false);
    const companionCard = cards.find((card) => card.key === "companion");
    expect(companionCard?.details.some((detail) => detail.label === "主题 · 牛棚牛崽" && detail.value === 2)).toBe(true);
    expect(companionCard?.series.map((series) => series.points.length)).toEqual([7, 7, 7, 7, 7]);
  });

  it("switches KPI and card totals between today, 7 days and 30 days", async () => {
    const { readAnalyticsSnapshot } = await import("@/lib/analytics/queries");
    const { buildAnalyticsPayload } = await import("@/lib/analytics/cards");
    // This account distinguishes the 30-day total from the 7-day total.
    await createUser("range@example.com", `(($5::date - 10)::timestamp AT TIME ZONE 'Asia/Shanghai')`, [today]);
    try {
      for (const [key, registrations, checkins, actions, label] of [
        ["today", 1, 1, 8, "今日"],
        ["7d", 3, 2, 9, "最近 7 天"],
        ["30d", 4, 2, 9, "最近 30 天"],
      ] as const) {
        const payload = buildAnalyticsPayload(await readAnalyticsSnapshot(key));
        const cards = payload.groups.flatMap((group) => group.cards);
        expect(payload.kpis.find((kpi) => kpi.key === "new-users")).toMatchObject({ value: registrations, label: `${label}新增注册用户` });
        expect(payload.kpis.find((kpi) => kpi.key === "checkin-users")).toMatchObject({ value: checkins, label: `${label}签到人数` });
        expect(payload.kpis.find((kpi) => kpi.key === "interaction-actions")?.value).toBe(actions);
        expect(cards.find((card) => card.key === "users")?.primary).toMatchObject({ value: registrations, label: `${label}新增注册` });
        expect(cards.find((card) => card.key === "checkin")?.primary).toMatchObject({ value: checkins, label: `${label}签到人数` });
        expect(cards.find((card) => card.key === "feature-usage")?.primary?.value).toBe(actions);
        expect(cards.find((card) => card.key === "checkin")?.series[0].points).toHaveLength(payload.range.days);
        expect(cards.find((card) => card.key === "companion")?.primary?.label).toBe("当前积分资格");
        expect(cards.find((card) => card.key === "users")?.secondary[0]).toMatchObject({ label: "注册总量", value: 4 });
      }
    } finally {
      await pool.query('DELETE FROM auth_users WHERE email=$1', ["range@example.com"]);
    }
  });

  it("fills a complete 30-day series with zeros instead of missing dates", async () => {
    const { readAnalyticsSnapshot } = await import("@/lib/analytics/queries");
    const { buildAnalyticsPayload } = await import("@/lib/analytics/cards");
    const snapshot = await readAnalyticsSnapshot("30d");
    const payload = buildAnalyticsPayload(snapshot);
    const users = payload.groups.flatMap((group) => group.cards).find((card) => card.key === "users");
    expect(snapshot.range.dates).toHaveLength(30);
    expect(users?.series.every((series) => series.points.length === 30)).toBe(true);
    expect(users?.series.flatMap((series) => series.points).every((point) => Number.isFinite(point.value))).toBe(true);
    expect(payload.kpis.every((kpi) => kpi.value === null || Number.isFinite(kpi.value))).toBe(true);
  });

  it("keeps the read-only snapshot inside the query budget", async () => {
    const { readAnalyticsSnapshot } = await import("@/lib/analytics/queries");
    const started = performance.now();
    await readAnalyticsSnapshot("30d");
    expect(performance.now() - started).toBeLessThan(5_000);
  });
});

describe("analytics API", () => {
  it("requires an administrator and returns aggregate data only", async () => {
    const route = await import("@/app/api/manage/analytics/route");
    admin.value = null;
    const denied = await route.GET(new NextRequest("http://localhost/api/manage/analytics?range=today"));
    expect(denied.status).toBe(401);

    const { clearAnalyticsCache } = await import("@/lib/analytics/cache");
    clearAnalyticsCache();
    admin.value = { email: "admin@example.com" };
    const allowed = await route.GET(new NextRequest("http://localhost/api/manage/analytics?range=today"));
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("cache-control")).toContain("no-store");
    const body = await allowed.json() as Record<string, unknown>;
    expect(body.timezone).toBe("Asia/Shanghai");
    expect(allowed.headers.get("x-analytics-cache")).toBe("miss");
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("admin@example.com");
    expect(serialized).not.toContain(userId);
    expect(serialized).not.toContain(firstHash);
    const cached = await route.GET(new NextRequest("http://localhost/api/manage/analytics?range=today"));
    expect(cached.status).toBe(200);
    expect(cached.headers.get("x-analytics-cache")).toBe("hit");
    const refreshed = await route.GET(new NextRequest("http://localhost/api/manage/analytics?range=today&fresh=1"));
    expect(refreshed.status).toBe(200);
    expect(refreshed.headers.get("x-analytics-cache")).toBe("refresh");
  });

  it("offers a lightweight live scope for 30-second refresh", async () => {
    const route = await import("@/app/api/manage/analytics/route");
    admin.value = { email: "admin@example.com" };
    const response = await route.GET(new NextRequest("http://localhost/api/manage/analytics?scope=live&range=today"));
    expect(response.status).toBe(200);
    const body = await response.json() as { current: { eligibleUsers: number; activeUsers: number }; authority: { status: string } };
    expect(body.authority.status).toBe("live");
    expect(body.current.eligibleUsers).toBe(1);
    expect(body.current.activeUsers).toBe(2);
  });
});
