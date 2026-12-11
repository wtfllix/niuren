import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import EmbeddedPostgres from "embedded-postgres";
import { NextRequest } from "next/server";
import sharp from "sharp";
import type { Pool } from "pg";

const mail = vi.hoisted(() => new Map<string, string>());
vi.mock("@/lib/auth-mail", () => ({ sendLoginCode: async (email: string, otp: string) => { mail.set(email, otp); } }));

let postgres: EmbeddedPostgres;
let pool: Pool;
let authRoute: typeof import("@/app/api/auth/[...all]/route");
let accountRoute: typeof import("@/app/api/account/route");
let avatarRoute: typeof import("@/app/api/account/avatar/route");
let avatarImageRoute: typeof import("@/app/api/account/avatar/[version]/route");
let checkinRoute: typeof import("@/app/api/account/check-in/route");
let locationRoute: typeof import("@/app/api/v1/profile/location/route");
let mapStatsRoute: typeof import("@/app/api/v1/map/stats/route");
let locations: typeof import("@/lib/profile-location-server");
let liveCheckinRoute: typeof import("@/app/api/account/check-in/live/route");
let liveTokenRoute: typeof import("@/app/api/account/live-checkin-token/route");
let checkins: typeof import("@/lib/account-checkin-server");
let accounts: typeof import("@/lib/account-server");
let accountHonors: typeof import("@/lib/account-honor-server");
let auth: typeof import("@/lib/auth");
let devices: typeof import("@/lib/rating-device");
let interaction: typeof import("@/lib/interaction-device");
let eventStickers: typeof import("@/lib/event-sticker-server");
let eventComments: typeof import("@/lib/event-comment-server");
let eventRatings: typeof import("@/lib/event-rating-server");
let moderation: typeof import("@/lib/moderation-server");

async function unusedPort() {
  const server = createServer();
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const port = (server.address() as { port: number }).port;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

beforeAll(async () => {
  const port = await unusedPort();
  postgres = new EmbeddedPostgres({ databaseDir: await mkdtemp(join(tmpdir(), "niuren-accounts-")), port, user: "postgres", password: "test-only-password", persistent: false, onLog: () => {}, onError: () => {} });
  await postgres.initialise();
  await postgres.start();
  vi.stubEnv("AUTH_ENABLED", "true");
  vi.stubEnv("DATABASE_URL", `postgresql://postgres:test-only-password@127.0.0.1:${port}/postgres`);
  vi.stubEnv("BETTER_AUTH_SECRET", "integration-only-secret-for-account-tests-2026");
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
  vi.stubEnv("RATING_COOKIE_SECRET", "integration-only-rating-cookie-secret-2026");
  vi.stubEnv("RATINGS_ENABLED", "true");
  vi.stubEnv("COMMENTS_ENABLED", "true");
  const database = await import("@/lib/database");
  pool = database.getDatabasePool()!;
  for (const file of (await readdir("deploy/postgres")).filter((name) => name.endsWith(".sql")).sort()) {
    await pool.query(await readFile(join("deploy/postgres", file), "utf8"));
  }
  authRoute = await import("@/app/api/auth/[...all]/route");
  accountRoute = await import("@/app/api/account/route");
  avatarRoute = await import("@/app/api/account/avatar/route");
  avatarImageRoute = await import("@/app/api/account/avatar/[version]/route");
  checkinRoute = await import("@/app/api/account/check-in/route");
  locationRoute = await import("@/app/api/v1/profile/location/route");
  mapStatsRoute = await import("@/app/api/v1/map/stats/route");
  locations = await import("@/lib/profile-location-server");
  liveCheckinRoute = await import("@/app/api/account/check-in/live/route");
  liveTokenRoute = await import("@/app/api/account/live-checkin-token/route");
  checkins = await import("@/lib/account-checkin-server");
  accounts = await import("@/lib/account-server");
  accountHonors = await import("@/lib/account-honor-server");
  auth = await import("@/lib/auth");
  devices = await import("@/lib/rating-device");
  interaction = await import("@/lib/interaction-device");
  eventStickers = await import("@/lib/event-sticker-server");
  eventComments = await import("@/lib/event-comment-server");
  eventRatings = await import("@/lib/event-rating-server");
  moderation = await import("@/lib/moderation-server");
}, 60000);

beforeEach(async () => {
  mail.clear();
  await pool.query(`TRUNCATE auth_identity_ids, interaction_identities, auth_audit_events, auth_request_limits,
    auth_rate_limits, auth_verifications, ratings, rating_aggregates, event_ratings, event_rating_aggregates,
    person_comments, event_comments, niuren_notes, danmu_hot_items RESTART IDENTITY CASCADE`);
});

describe("event comment time ordering", () => {
  it("paginates both directions by submission time with tied timestamps, independently of review time", async () => {
    const { timelineEvents } = await import("@/lib/timeline-events");
    const { GET } = await import("@/app/api/v1/events/[id]/comments/route");
    const eventId = timelineEvents[0].id;
    const ids: string[] = [];
    for (let index = 0; index < 29; index++) {
      const result = await pool.query<{ id: string }>(
        `INSERT INTO event_comments (event_id, device_id_hash, content, status, created_at, reviewed_at)
         VALUES ($1, $2, $3, 'approved', $4, $5) RETURNING id::text`,
        [eventId, "a".repeat(64), `留言 ${index}`, new Date(Date.UTC(2026, 9, 1, 0, Math.floor(index / 3))),
          new Date(Date.UTC(2026, 9, 2, 0, 29 - index))],
      );
      ids.push(result.rows[0].id);
    }
    await pool.query(`INSERT INTO event_comments (event_id, device_id_hash, content, status)
      VALUES ($1, $2, '待审核留言', 'pending'), ('another-event', $2, '其他活动留言', 'approved')`, [eventId, "b".repeat(64)]);
    for (const order of ["asc", "desc"] as const) {
      const received: string[] = [];
      let cursor: string | null = null;
      do {
        const query = new URLSearchParams({ order });
        if (cursor) query.set("cursor", cursor);
        const response = await GET(request(`/api/v1/events/${eventId}/comments?${query}`), { params: Promise.resolve({ id: eventId }) });
        expect(response.status).toBe(200);
        const page = await response.json();
        expect(page.count).toBe(29);
        received.push(...page.comments.map((comment: { id: string }) => comment.id));
        cursor = page.nextCursor;
        expect(page.hasMore).toBe(cursor !== null);
        expect(received.length).toBeLessThanOrEqual(29);
      } while (cursor);
      expect(received).toEqual(order === "asc" ? ids : [...ids].reverse());
    }
    const context = { params: Promise.resolve({ id: eventId }) };
    const defaultPage = await (await GET(request(`/api/v1/events/${eventId}/comments`), context)).json();
    expect(defaultPage.comments[0].id).toBe(ids.at(-1));
    expect((await GET(request(`/api/v1/events/${eventId}/comments?order=invalid`), context)).status).toBe(400);
  });
});

describe("voluntary profile location", () => {
  const path = "/api/v1/profile/location";
  function put(body: unknown, cookie = "") {
    return new NextRequest(`http://localhost:3000${path}`, { method: "PUT", headers: { origin: "http://localhost:3000", "content-type": "application/json", cookie }, body: JSON.stringify(body) });
  }
  it("requires login for both reading and saving", async () => {
    expect((await locationRoute.GET(request(path))).status).toBe(401);
    expect((await locationRoute.PUT(put({ province: "广东省", city: "深圳市" }))).status).toBe(401);
  });
  it("reads only the current user's position and persists updates and timestamp", async () => {
    const a = await login("location-a@example.com");
    const b = await login("location-b@example.com");
    const initial = await locationRoute.GET(request(path, undefined, a.cookie));
    expect(initial.headers.get("cache-control")).toBe("private, no-store");
    expect(await initial.json()).toEqual({ province: null, city: null });
    const position = { province: "广东省", city: "深圳市" };
    expect(await (await locationRoute.PUT(put(position, a.cookie))).json()).toEqual(position);
    expect(await (await locationRoute.GET(request(path, undefined, b.cookie))).json()).toEqual({ province: null, city: null });
    expect((await locationRoute.GET(request(`${path}?userId=${a.session.user.id}`, undefined, b.cookie))).status).toBe(400);
    const profile = await (await accountRoute.GET(request("/api/account", undefined, a.cookie))).json();
    expect(profile.user).toMatchObject({ locationProvince: "广东省", locationCity: "深圳市" });
    expect(profile.user.locationUpdatedAt).toBeTruthy();
    const update = { province: "台湾省", city: "台北市" };
    expect(await (await locationRoute.PUT(put(update, a.cookie))).json()).toEqual(update);
    expect(await (await locationRoute.GET(request(path, undefined, a.cookie))).json()).toEqual(update);
  });
  it("rejects province/city mismatch, foreign origins, extra fields and oversized bodies", async () => {
    const a = await login("location-invalid@example.com");
    for (const invalid of [{ province: "广东省", city: "上海市" }, { province: "台湾", city: "台北市" }, { province: "香港特别行政区", city: "深圳市" }, { province: "广东省", city: "深圳市", userId: "another" }]) {
      expect((await locationRoute.PUT(put(invalid, a.cookie))).status).toBe(400);
    }
    const foreign = put({ province: "海外" }, a.cookie);
    foreign.headers.set("origin", "https://foreign.example");
    expect((await locationRoute.PUT(foreign)).status).toBe(403);
    expect((await locationRoute.PUT(put({ province: "x".repeat(3000) }, a.cookie))).status).toBe(413);
    expect(await locations.getMyLocation(a.session.user.id)).toEqual({ province: null, city: null });
  });
  it("normalizes overseas and rechecks revoked sessions before writing", async () => {
    const a = await login("location-overseas@example.com");
    expect(await (await locationRoute.PUT(put({ province: "海外", city: "东京" }, a.cookie))).json()).toEqual({ province: "海外", city: null });
    await accounts.revokeSessions(a.session, true);
    await expect(locations.saveMyLocation(a.session, { province: "台湾省", city: "台北市" })).rejects.toMatchObject({ status: 401 });
    expect(await locations.getMyLocation(a.session.user.id)).toEqual({ province: "海外", city: null });
  });
  it("immediately refreshes repeated stats GETs after committed PUTs, while retaining small city counts in provinces", async () => {
    const members = await Promise.all(["a", "b", "c"].map((suffix) => login(`location-refresh-${suffix}@example.com`)));
    const statsPath = "/api/v1/map/stats";
    async function readStats() {
      const response = await mapStatsRoute.GET(request(statsPath));
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      return await response.json();
    }
    expect(mapStatsRoute.dynamic).toBe("force-dynamic");
    expect(await readStats()).toEqual({ provinceStats: [], cityStats: [], overseasCount: 0 });
    for (const [index, member] of members.entries()) {
      expect((await locationRoute.PUT(put({ province: "广东省", city: "深圳市" }, member.cookie))).status).toBe(200);
      const stats = await readStats();
      expect(stats.provinceStats).toEqual([{ province: "广东省", count: index + 1 }]);
      expect(stats.cityStats).toEqual(index < 2 ? [] : [{ province: "广东省", city: "深圳市", count: 3 }]);
    }
    expect((await locationRoute.PUT(put({ province: "海外", city: "东京" }, members[0].cookie))).status).toBe(200);
    expect(await readStats()).toEqual({ provinceStats: [{ province: "广东省", count: 2 }], cityStats: [], overseasCount: 1 });
    expect((await locationRoute.PUT(put({ province: "台湾省", city: "台北市" }, members[1].cookie))).status).toBe(200);
    const final = await readStats();
    expect(final.provinceStats).toHaveLength(2);
    expect(final.provinceStats).toEqual(expect.arrayContaining([{ province: "广东省", count: 1 }, { province: "台湾省", count: 1 }]));
    expect(final.cityStats).toEqual([]);
    expect(final.overseasCount).toBe(1);
  });
  it("blocks location writes through other account and authentication actions", async () => {
    const account = await login("location-bypass@example.com");
    const location = { province: "广东省", city: "深圳市" };
    expect((await locationRoute.PUT(put(location, account.cookie))).status).toBe(200);
    const injectedFields = { locationProvince: "广东省", locationCity: "上海市" };
    for (const body of [
      { action: "update-name", name: "审计牛崽", ...injectedFields },
      { action: "update-niu-address", niuAddress: "海洋公园", ...injectedFields },
      { action: "update-resident-status", selectedResidentStatusId: null, ...injectedFields },
      { action: "update-honor-display", honorIds: [], ...injectedFields },
      { action: "update-name", name: "审计牛崽", profile: injectedFields },
      { action: "update-location", ...injectedFields },
    ]) {
      expect((await accountRoute.POST(request("/api/account", body, account.cookie))).status).toBe(400);
    }
    expect((await authentication("update-user", injectedFields, account.cookie)).status).toBe(404);
    expect((await authentication("sign-in/email-otp", { email: account.session.user.email, otp: "123456", ...injectedFields }, account.cookie)).status).toBe(400);
    expect(await locations.getMyLocation(account.session.user.id)).toEqual(location);
    expect((await locationRoute.PUT(put({ province: "广东省", city: "上海市" }, account.cookie))).status).toBe(400);
    expect(await locations.getMyLocation(account.session.user.id)).toEqual(location);
  });
  it("returns anonymous aggregates including Hong Kong, Macau, Taiwan and separate overseas, protects small cities and excludes bans", async () => {
    const fixtures = [
      { province: "广东省", city: "深圳市", count: 3 }, { province: "广东省", city: "广州市", count: 2 },
      { province: "台湾省", city: "台北市", count: 3 }, { province: "香港特别行政区", city: "香港", count: 3 },
      { province: "澳门特别行政区", city: "澳门", count: 1 }, { province: "海外", city: null, count: 2 },
    ];
    let index = 0;
    for (const fixture of fixtures) for (let i = 0; i < fixture.count; i++) {
      const id = (++index).toString(16).padStart(64, "0");
      await pool.query("INSERT INTO auth_identity_ids(id) VALUES($1)", [id]);
      await pool.query(`INSERT INTO auth_users(id,name,email,"interactionHash","locationProvince","locationCity","locationUpdatedAt") VALUES($1,'secret-name',$2,$3,$4,$5,NOW())`, [id, `secret-${index}@example.com`, auth.accountInteractionHash(id), fixture.province, fixture.city]);
    }
    const banned = await login("location-banned@example.com");
    await locations.saveMyLocation(banned.session, { province: "广东省", city: "深圳市" });
    await accounts.setAccountBan(banned.session.user.id, true, "test");
    const response = await mapStatsRoute.GET(request("/api/v1/map/stats"));
    expect(response.headers.get("cache-control")).toBe("no-store");
    const stats = await response.json();
    expect(Object.keys(stats).sort()).toEqual(["cityStats", "overseasCount", "provinceStats"]);
    expect(stats.provinceStats).toEqual(expect.arrayContaining([
      { province: "广东省", count: 5 }, { province: "台湾省", count: 3 },
      { province: "香港特别行政区", count: 3 }, { province: "澳门特别行政区", count: 1 },
    ]));
    expect(stats.provinceStats).toHaveLength(4);
    expect(stats.overseasCount).toBe(2);
    expect(stats.cityStats).toHaveLength(3);
    expect(stats.cityStats.every((item: { count: number }) => item.count >= 3)).toBe(true);
    for (const item of stats.provinceStats) expect(Object.keys(item).sort()).toEqual(["count", "province"]);
    for (const item of stats.cityStats) expect(Object.keys(item).sort()).toEqual(["city", "count", "province"]);
    expect(JSON.stringify(stats)).not.toContain("secret");
    expect((await mapStatsRoute.GET(request("/api/v1/map/stats?userId=someone"))).status).toBe(400);
  });
});

describe("daily account check-ins", () => {
  it("creates one record per Shanghai day and is idempotent for repeated API requests", async () => {
    const account = await login("checkin-repeat@example.com");
    const path = "/api/account/check-in";
    const before = await checkinRoute.GET(request(path, undefined, account.cookie));
    expect(before.headers.get("cache-control")).toBe("private, no-store");
    expect(await before.json()).toEqual({ ok: true, checkin: { checkedInToday: false, totalDays: 0, lastCheckinDate: null } });

    const first = await checkinRoute.POST(request(path, {}, account.cookie));
    expect(first.status).toBe(200);
    expect(first.headers.get("cache-control")).toBe("private, no-store");
    const firstBody = await first.json();
    expect(firstBody).toMatchObject({ ok: true, newlyCheckedIn: true, newHonors: [], checkin: { checkedInToday: true, totalDays: 1 } });
    const second = await checkinRoute.POST(request(path, {}, account.cookie));
    expect(firstBody.reward).toMatchObject({ awardedPoints: 10, rewardId: expect.any(String), availablePoints: 10 });
    expect(await second.json()).toEqual({ ...firstBody, newlyCheckedIn: false, reward: { awardedPoints: 0, rewardId: null, availablePoints: 10 } });
    expect((await pool.query("SELECT id,checkin_date::text AS date FROM user_checkins WHERE user_id=$1", [account.session.user.id])).rows).toHaveLength(1);
    expect(await (await checkinRoute.GET(request(path, undefined, account.cookie))).json()).toEqual({ ok: true, checkin: firstBody.checkin });
  });

  it("keeps users independent and counts nonconsecutive days without streaks", async () => {
    const a = await login("checkin-a@example.com");
    const b = await login("checkin-b@example.com");
    const days = ["2026-09-01T16:10:00Z", "2026-09-03T16:10:00Z", "2026-09-08T16:10:00Z"];
    for (const date of days) await checkins.checkInUser(a.session.user.id, new Date(date));
    await checkins.checkInUser(b.session.user.id, new Date(days[0]));
    expect(await checkins.getUserCheckinStats(a.session.user.id, new Date(days[2]))).toEqual({ checkedInToday: true, totalDays: 3, lastCheckinDate: "2026-09-09" });
    expect(await checkins.getUserCheckinStats(a.session.user.id, new Date("2026-09-10T16:10:00Z"))).toEqual({ checkedInToday: false, totalDays: 3, lastCheckinDate: "2026-09-09" });
    expect(await checkins.getUserCheckinStats(b.session.user.id, new Date(days[2]))).toEqual({ checkedInToday: false, totalDays: 1, lastCheckinDate: "2026-09-02" });
  });

  it.each([
    { previousDays: 5, expectedHonors: [] },
    { previousDays: 6, expectedHonors: ["checkin_7"] },
    { previousDays: 29, expectedHonors: ["checkin_7", "checkin_30"] },
    { previousDays: 99, expectedHonors: ["checkin_7", "checkin_30", "checkin_100"] },
    { previousDays: 364, expectedHonors: ["checkin_7", "checkin_30", "checkin_100", "checkin_365"] },
  ])("grants cumulative check-in honors after $previousDays previous days", async ({ previousDays, expectedHonors }) => {
    const account = await login(`checkin-milestone-${previousDays}@example.com`);
    const userId = account.session.user.id;
    const now = new Date("2026-09-14T04:00:00Z");
    await pool.query(
      `INSERT INTO user_checkins (user_id,checkin_date)
       SELECT $1, $2::date - series.day FROM generate_series(1,$3) AS series(day)`,
      [userId, "2026-09-14", previousDays],
    );
    const first = await checkins.checkInUser(userId, now);
    expect(first).toMatchObject({ newlyCheckedIn: true, checkin: { checkedInToday: true, totalDays: previousDays + 1 }, newHonors: expectedHonors });
    const duplicate = await checkins.checkInUser(userId, now);
    expect(duplicate).toMatchObject({ newlyCheckedIn: false, checkin: first.checkin, newHonors: [] });
    const honors = await pool.query<{ honor_id: string; source: string; metadata: { totalDays: number } }>(
      "SELECT honor_id,source,metadata FROM user_honors WHERE user_id=$1 AND honor_id LIKE 'checkin_%' ORDER BY honor_id",
      [userId],
    );
    expect(honors.rows.map((row) => row.honor_id)).toEqual([...expectedHonors].sort());
    expect(honors.rows.every((row) => row.source === "account_checkin" && row.metadata.totalDays === previousDays + 1)).toBe(true);
  });

  it("rolls back the seventh check-in when its honor grant fails", async () => {
    const account = await login("checkin-rollback@example.com");
    const userId = account.session.user.id;
    await pool.query(
      `INSERT INTO user_checkins (user_id,checkin_date)
       SELECT $1, '2026-09-14'::date - series.day FROM generate_series(1,6) AS series(day)`,
      [userId],
    );
    await pool.query(`CREATE FUNCTION reject_checkin_honor() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.honor_id='checkin_7' THEN RAISE EXCEPTION 'test honor failure'; END IF; RETURN NEW; END $$`);
    await pool.query("CREATE TRIGGER reject_checkin_honor_trigger BEFORE INSERT ON user_honors FOR EACH ROW EXECUTE FUNCTION reject_checkin_honor()");
    try {
      await expect(checkins.checkInUser(userId, new Date("2026-09-14T04:00:00Z"))).rejects.toThrow("test honor failure");
      expect((await pool.query("SELECT COUNT(*)::integer AS count FROM user_checkins WHERE user_id=$1", [userId])).rows[0].count).toBe(6);
      expect((await pool.query("SELECT COUNT(*)::integer AS count FROM user_honors WHERE user_id=$1 AND honor_id='checkin_7'", [userId])).rows[0].count).toBe(0);
    } finally {
      await pool.query("DROP TRIGGER reject_checkin_honor_trigger ON user_honors");
      await pool.query("DROP FUNCTION reject_checkin_honor()");
    }
  });

  it("registers all four cumulative check-in stickers", async () => {
    const { getHonorById } = await import("@/lib/account-honors");
    for (const [days, label, english] of [
      [7, "常来坐坐", "REGULAR VISITOR"],
      [30, "牛棚熟客", "FAMILIAR FACE"],
      [100, "百日相伴", "100 DAYS TOGETHER"],
      [365, "一年同行", "ONE YEAR TOGETHER"],
    ] as const) {
      expect(getHonorById(`checkin_${days}`)).toMatchObject({
        label, english, type: "sticker", shape: "circle", imageUrl: `/images/account/honors/checkin_${days}-web-v1.webp`,
      });
    }
  });

  it("enforces the unique user/day key and cascades on account deletion", async () => {
    const account = await login("checkin-constraints@example.com");
    await checkins.checkInUser(account.session.user.id, new Date("2026-09-13T16:01:00Z"));
    await expect(pool.query("INSERT INTO user_checkins (user_id,checkin_date) VALUES ($1,$2::date)", [account.session.user.id, "2026-09-14"])).rejects.toMatchObject({ code: "23505" });
    await pool.query("DELETE FROM auth_users WHERE id=$1", [account.session.user.id]);
    expect((await pool.query("SELECT id FROM user_checkins WHERE user_id=$1", [account.session.user.id])).rows).toHaveLength(0);
  });

  it("rejects guests, foreign origins, and all client-supplied identity or date fields", async () => {
    const path = "/api/account/check-in";
    expect((await checkinRoute.GET(request(path))).status).toBe(401);
    expect((await checkinRoute.POST(request(path, {}))).status).toBe(401);
    const account = await login("checkin-security@example.com");
    const foreign = request(path, {}, account.cookie);
    foreign.headers.set("origin", "https://foreign.example");
    expect((await checkinRoute.POST(foreign)).status).toBe(403);
    for (const body of [{ userId: account.session.user.id }, { date: "2026-09-14" }, { checkinDate: "2026-09-14" }, { timezone: "UTC" }]) {
      expect((await checkinRoute.POST(request(path, body, account.cookie))).status).toBe(400);
    }
    expect((await checkinRoute.GET(request(`${path}?userId=${account.session.user.id}`, undefined, account.cookie))).status).toBe(400);
    expect((await checkinRoute.POST(request(`${path}?date=2026-09-14`, {}, account.cookie))).status).toBe(400);
    expect((await pool.query("SELECT id FROM user_checkins WHERE user_id=$1", [account.session.user.id])).rows).toHaveLength(0);
  });
});

function liveRequest(token?: string, authorization?: string) {
  return new NextRequest("http://localhost:3000/api/account/check-in/live", {
    method: "POST",
    headers: authorization !== undefined ? { authorization } : token ? { authorization: `Bearer ${token}` } : {},
  });
}

function tokenRequest(method: "GET" | "POST" | "DELETE", cookie = "", origin = "http://localhost:3000") {
  return new NextRequest("http://localhost:3000/api/account/live-checkin-token", { method, headers: { cookie, origin } });
}

describe("live check-in tokens and first-entry source", () => {
  it("applies migration 026 twice and retains the source constraints", async () => {
    const migration = await readFile("deploy/postgres/026-account-live-checkin.sql", "utf8");
    await pool.query(migration);
    await pool.query(migration);
    const account = await login("live-migration@example.com");
    await pool.query("INSERT INTO user_checkins (user_id, checkin_date) VALUES ($1, '2026-01-01')", [account.session.user.id]);
    expect((await pool.query("SELECT source FROM user_checkins WHERE user_id=$1", [account.session.user.id])).rows).toEqual([{ source: "manual" }]);
    await expect(pool.query("INSERT INTO user_checkins (user_id, checkin_date, source) VALUES ($1, '2026-01-02', 'invalid')", [account.session.user.id])).rejects.toThrow();
  });

  it("requires a site session and origin to manage a token, and never returns its hash", async () => {
    const account = await login("live-manage@example.com");
    expect((await liveTokenRoute.GET(tokenRequest("GET"))).status).toBe(401);
    expect((await liveTokenRoute.POST(tokenRequest("POST", account.cookie, "https://foreign.example"))).status).toBe(403);
    expect((await liveTokenRoute.DELETE(tokenRequest("DELETE", account.cookie, "https://foreign.example"))).status).toBe(403);
    expect(await (await liveTokenRoute.GET(tokenRequest("GET", account.cookie))).json()).toEqual({ ok: true, configured: false });
    const created = await liveTokenRoute.POST(tokenRequest("POST", account.cookie));
    expect(created.headers.get("cache-control")).toBe("private, no-store");
    const body = await created.json() as { token: string };
    expect(body.token).toMatch(/^niu_live_[A-Za-z0-9_-]{43}$/);
    const stored = (await pool.query("SELECT token_hash FROM account_live_checkin_tokens WHERE user_id=$1", [account.session.user.id])).rows[0].token_hash as string;
    expect(stored).toMatch(/^[a-f0-9]{64}$/);
    expect(stored).not.toBe(body.token);
    const status = await liveTokenRoute.GET(tokenRequest("GET", account.cookie));
    const statusText = await status.text();
    expect(JSON.parse(statusText)).toMatchObject({ ok: true, configured: true });
    expect(statusText).not.toContain(stored);
  });

  it("rotates and revokes tokens, rejects malformed authorization, and checks banned users", async () => {
    const account = await login("live-rotate@example.com");
    expect((await liveCheckinRoute.POST(liveRequest())).status).toBe(401);
    expect((await liveCheckinRoute.POST(liveRequest(undefined, "Basic x"))).status).toBe(401);
    expect((await liveCheckinRoute.POST(liveRequest(undefined, "Bearer bad"))).status).toBe(401);
    const first = (await (await liveTokenRoute.POST(tokenRequest("POST", account.cookie))).json()).token as string;
    const second = (await (await liveTokenRoute.POST(tokenRequest("POST", account.cookie))).json()).token as string;
    expect(first).not.toBe(second);
    expect((await liveCheckinRoute.POST(liveRequest(first))).status).toBe(401);
    await pool.query("UPDATE auth_users SET banned=TRUE WHERE id=$1", [account.session.user.id]);
    expect((await liveCheckinRoute.POST(liveRequest(second))).status).toBe(401);
    expect((await pool.query("SELECT COUNT(*)::integer AS count FROM user_checkins WHERE user_id=$1", [account.session.user.id])).rows[0].count).toBe(0);
    await pool.query("UPDATE auth_users SET banned=FALSE WHERE id=$1", [account.session.user.id]);
    expect((await liveCheckinRoute.POST(liveRequest(second))).status).toBe(200);
    expect((await liveTokenRoute.DELETE(tokenRequest("DELETE", account.cookie))).status).toBe(200);
    expect((await liveCheckinRoute.POST(liveRequest(second))).status).toBe(401);
  });

  it("cascades token deletion with its user", async () => {
    const account = await login("live-cascade@example.com");
    const token = (await (await liveTokenRoute.POST(tokenRequest("POST", account.cookie))).json()).token as string;
    await pool.query("DELETE FROM auth_users WHERE id=$1", [account.session.user.id]);
    expect((await pool.query("SELECT COUNT(*)::integer AS count FROM account_live_checkin_tokens")).rows[0].count).toBe(0);
    expect((await liveCheckinRoute.POST(liveRequest(token))).status).toBe(401);
  });

  it("signs in with Bearer token and returns an idempotent result", async () => {
    const account = await login("live-route@example.com");
    const token = (await (await liveTokenRoute.POST(tokenRequest("POST", account.cookie))).json()).token as string;
    expect((await liveCheckinRoute.POST(new NextRequest("http://localhost:3000/api/account/check-in/live?userId=other", { method: "POST", headers: { authorization: `Bearer ${token}` } }))).status).toBe(400);
    expect((await liveCheckinRoute.POST(new NextRequest("http://localhost:3000/api/account/check-in/live", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ userId: "other" }) }))).status).toBe(400);
    const first = await liveCheckinRoute.POST(liveRequest(token));
    expect(first.headers.get("cache-control")).toBe("private, no-store");
    expect(await first.json()).toMatchObject({ ok: true, newlyCheckedIn: true, checkin: { checkedInToday: true, totalDays: 1 }, newHonors: [] });
    expect(await (await liveCheckinRoute.POST(liveRequest(token))).json()).toMatchObject({ ok: true, newlyCheckedIn: false, newHonors: [] });
    expect((await pool.query("SELECT source FROM user_checkins WHERE user_id=$1", [account.session.user.id])).rows).toEqual([{ source: "live" }]);
  });

  it.each(["manual", "live"] as const)("keeps the first %s source on same-day duplicates", async (firstSource) => {
    const account = await login(`live-source-${firstSource}@example.com`);
    const now = new Date("2026-09-14T04:00:00Z");
    expect((await checkins.checkInUser(account.session.user.id, { now, source: firstSource })).newlyCheckedIn).toBe(true);
    expect((await checkins.checkInUser(account.session.user.id, { now, source: firstSource === "manual" ? "live" : "manual" })).newlyCheckedIn).toBe(false);
    expect((await pool.query("SELECT source FROM user_checkins WHERE user_id=$1", [account.session.user.id])).rows).toEqual([{ source: firstSource }]);
  });

  it.each([6, 29, 99, 364])("grants existing honors when live check-in follows %i days", async (previousDays) => {
    const account = await login(`live-honor-${previousDays}@example.com`);
    await pool.query("INSERT INTO user_checkins (user_id,checkin_date) SELECT $1, '2026-09-14'::date - day FROM generate_series(1,$2) AS day", [account.session.user.id, previousDays]);
    const result = await checkins.checkInUser(account.session.user.id, { now: new Date("2026-09-14T04:00:00Z"), source: "live" });
    expect(result.newHonors).toContain(`checkin_${previousDays + 1}`);
    expect((await pool.query("SELECT source FROM user_checkins WHERE user_id=$1 AND checkin_date='2026-09-14'", [account.session.user.id])).rows).toEqual([{ source: "live" }]);
  });
});

describe("resident identity preferences", () => {
  async function addDays(userId: string, from: number, count: number) {
    await pool.query(
      `INSERT INTO user_checkins (user_id, checkin_date)
       SELECT $1, '2026-09-14'::date - series.day FROM generate_series($2::integer,$3::integer) AS series(day)`,
      [userId, from, from + count - 1],
    );
  }

  it("derives account identity from cumulative days and keeps NULL as auto mode", async () => {
    const account = await login("resident-auto@example.com");
    const get = async () => (await accountRoute.GET(request("/api/account", undefined, account.cookie))).json();
    expect(await get()).toMatchObject({ residentStatus: { selectedId: null, display: { id: "newborn_calf", label: "初生牛犊" }, auto: true, totalCheckinDays: 0, next: { id: "little_calf", remainingDays: 7 } } });
    await addDays(account.session.user.id, 0, 7);
    expect(await get()).toMatchObject({ residentStatus: { selectedId: null, display: { id: "little_calf" }, totalCheckinDays: 7 } });
    await addDays(account.session.user.id, 7, 23);
    expect(await get()).toMatchObject({ residentStatus: { selectedId: null, display: { id: "resident_calf" }, totalCheckinDays: 30 } });
    expect((await pool.query("SELECT selected_resident_status_id FROM auth_users WHERE id=$1", [account.session.user.id])).rows[0].selected_resident_status_id).toBeNull();
  });

  it("validates against authoritative check-ins, preserves a manual choice, and restores auto mode", async () => {
    const account = await login("resident-manual@example.com");
    const userId = account.session.user.id;
    await addDays(userId, 0, 150);
    const save = (selectedResidentStatusId: string | null) => accountRoute.POST(request("/api/account", { action: "update-resident-status", selectedResidentStatusId }, account.cookie));
    for (const invalid of ["cowshed_old_friend", "unknown_status"]) {
      const response = await save(invalid);
      expect(response.status).toBe(400);
    }
    expect((await pool.query("SELECT selected_resident_status_id FROM auth_users WHERE id=$1", [userId])).rows[0].selected_resident_status_id).toBeNull();

    const manual = await save("little_calf");
    expect(manual.status).toBe(200);
    expect(await manual.json()).toMatchObject({ residentStatus: { selectedId: "little_calf", display: { id: "little_calf" }, auto: false } });
    await addDays(userId, 150, 215);
    const afterCheckin = await (await accountRoute.GET(request("/api/account", undefined, account.cookie))).json();
    expect(afterCheckin.residentStatus).toMatchObject({ selectedId: "little_calf", display: { id: "little_calf" }, totalCheckinDays: 365, next: null });

    const oldFriend = await save("cowshed_old_friend");
    expect(oldFriend.status).toBe(200);
    expect(await oldFriend.json()).toMatchObject({ residentStatus: { selectedId: "cowshed_old_friend", display: { id: "cowshed_old_friend" } } });
    const automatic = await save(null);
    expect(automatic.status).toBe(200);
    expect(await automatic.json()).toMatchObject({ residentStatus: { selectedId: null, display: { id: "cowshed_old_friend" }, auto: true } });
    expect((await pool.query("SELECT selected_resident_status_id FROM auth_users WHERE id=$1", [userId])).rows[0].selected_resident_status_id).toBeNull();
    expect((await accountHonors.getUserHonors(userId)).map((honor) => honor.id)).toEqual(["first_resident"]);
  });

  it("falls back safely for anomalous stored IDs without making the account API fail", async () => {
    const account = await login("resident-corrupt@example.com");
    await addDays(account.session.user.id, 0, 30);
    await pool.query("UPDATE auth_users SET selected_resident_status_id='old_status' WHERE id=$1", [account.session.user.id]);
    const response = await accountRoute.GET(request("/api/account", undefined, account.cookie));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ residentStatus: { selectedId: null, auto: true, display: { id: "resident_calf" } } });
  });
});

afterAll(async () => { await pool?.end(); global.niurenDatabasePool = undefined; await new Promise((resolve) => setTimeout(resolve, 100)); await postgres?.stop(); vi.unstubAllEnvs(); }, 30000);

function request(path: string, body?: object, cookie = "") {
  return new NextRequest(`http://localhost:3000${path}`, {
    method: body ? "POST" : "GET",
    headers: { origin: "http://localhost:3000", "content-type": "application/json", "x-real-ip": "127.0.0.1", cookie },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

async function authentication(path: string, body: object, cookie = "") {
  return authRoute.POST(request(`/api/auth/${path}`, body, cookie), { params: Promise.resolve({ all: path.split("/") }) });
}

function cookies(response: Response, previous = "") {
  const jar = new Map(previous.split("; ").filter(Boolean).map((entry) => { const index = entry.indexOf("="); return [entry.slice(0, index), entry.slice(index + 1)]; }));
  for (const header of response.headers.getSetCookie()) { const [entry] = header.split(";"); const index = entry.indexOf("="); jar.set(entry.slice(0, index), entry.slice(index + 1)); }
  return [...jar].map(([key, value]) => `${key}=${value}`).join("; ");
}

async function login(email: string, cookie = "") {
  const sent = await authentication("email-otp/send-verification-otp", { email, type: "sign-in" }, cookie);
  expect(sent.status, JSON.stringify(await sent.clone().json())).toBe(200);
  cookie = cookies(sent, cookie);
  const response = await authentication("sign-in/email-otp", { email, otp: mail.get(email)! }, cookie);
  expect(response.status, JSON.stringify(await response.clone().json())).toBe(200);
  cookie = cookies(response, cookie);
  const session = await accounts.requireAccount(new Headers({ cookie }));
  return { cookie, session, hash: auth.accountInteractionHash(session.user.id) };
}

function anonymous() { const device = devices.newRatingDevice(); return { ...device, cookie: `niuren_rating_device=${device.cookieValue}` }; }

function avatarRequest(file: File, cookie: string, origin = "http://localhost:3000") {
  const formData = new FormData();
  formData.set("file", file);
  return new NextRequest("http://localhost:3000/api/account/avatar", {
    method: "POST",
    headers: { origin, "x-real-ip": "127.0.0.1", cookie },
    body: formData,
  });
}

describe("account lifecycle with PostgreSQL", () => {
  it("preserves the first device ID but leaves history anonymous until confirmation", async () => {
    const source = anonymous();
    await pool.query("INSERT INTO ratings (person_id,device_id_hash,score) VALUES ('person_demo_001',$1,5)", [source.deviceHash]);
    const account = await login("first@example.com", source.cookie);
    expect(account.session.user.id).toBe(source.deviceHash);
    expect(await accounts.accountProfile(account.session.user.id)).toEqual({ role: "user", name: "", publicNumber: 2600100, revealNumber: true, selectedResidentStatusId: null, niuAddress: null, locationProvince: null, locationCity: null, locationUpdatedAt: null });
    expect((await accounts.accountItems(account.session.user.id, "personRatings", 0)).items).toHaveLength(0);
    expect((await accounts.pendingImports(account.session.user.id))[0].counts.personRatings).toBe(1);
    await accounts.mergeAnonymousData(account.session, source.deviceHash);
    expect((await accounts.accountItems(account.session.user.id, "personRatings", 0)).items[0].score).toBe(5);
    expect((await interaction.interactionDevice(request("/", undefined, source.cookie))).deviceHash).not.toBe(account.hash);
    expect((await interaction.interactionDevice(request("/", undefined, account.cookie))).deviceHash).toBe(account.hash);
  });

  it("assigns permanent sequential public numbers and acknowledges the reveal once", async () => {
    const first = await login("number-one@example.com");
    const second = await login("number-two@example.com");
    expect((await accounts.accountProfile(first.session.user.id)).publicNumber).toBe(2600100);
    expect((await accounts.accountProfile(second.session.user.id)).publicNumber).toBe(2600101);

    const before = await accountRoute.GET(request("/api/account", undefined, first.cookie));
    expect(await before.json()).toMatchObject({ user: { publicNumber: 2600100 }, revealNumber: true });
    expect((await accountRoute.POST(request("/api/account", { action: "acknowledge-number" }, first.cookie))).status).toBe(200);
    expect((await accountRoute.POST(request("/api/account", { action: "acknowledge-number" }, first.cookie))).status).toBe(200);
    expect(await accounts.accountProfile(first.session.user.id)).toEqual({ role: "user", name: "", publicNumber: 2600100, revealNumber: false, selectedResidentStatusId: null, niuAddress: null, locationProvince: null, locationCity: null, locationUpdatedAt: null });
    await expect(pool.query("UPDATE auth_users SET public_number=2600999 WHERE id=$1", [first.session.user.id])).rejects.toThrow(/cannot be changed/);
  });

  it("requires a signed-in same-origin request to update the resident name", async () => {
    const unauthorized = await accountRoute.POST(request("/api/account", { action: "update-name", name: "牛棚居民" }));
    expect(unauthorized.status).toBe(401);

    const account = await login("name-origin@example.com");
    const foreign = request("/api/account", { action: "update-name", name: "牛棚居民" }, account.cookie);
    foreign.headers.set("origin", "https://foreign.example");
    expect((await accountRoute.POST(foreign)).status).toBe(403);
    expect((await pool.query("SELECT name FROM auth_users WHERE id=$1", [account.session.user.id])).rows[0].name).toBe("");
  });

  it("validates and persists the NIU address through the account API", async () => {
    const account = await login("niu-address@example.com");
    const path = "/api/account";
    expect((await accountRoute.POST(request(path, { action: "update-niu-address", niuAddress: "芜湖团播基地" }))).status).toBe(401);
    expect((await accountRoute.POST(request(path, { action: "update-niu-address", niuAddress: "未知住址" }, account.cookie))).status).toBe(400);
    const saved = await accountRoute.POST(request(path, { action: "update-niu-address", niuAddress: "芜湖团播基地" }, account.cookie));
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({ ok: true, niuAddress: "芜湖团播基地" });
    expect((await pool.query("SELECT niu_address FROM auth_users WHERE id=$1", [account.session.user.id])).rows[0].niu_address).toBe("芜湖团播基地");
    expect(await (await accountRoute.GET(request(path, undefined, account.cookie))).json()).toMatchObject({ user: { niuAddress: "芜湖团播基地" } });

    // A map address can be used as a snapshot, but only when it matches this account's current location.
    const saveLocation = (body: object) => locationRoute.PUT(new NextRequest("http://localhost:3000/api/v1/profile/location", {
      method: "PUT",
      headers: { origin: "http://localhost:3000", "content-type": "application/json", cookie: account.cookie },
      body: JSON.stringify(body),
    }));
    expect((await saveLocation({ province: "浙江省", city: "杭州市" })).status).toBe(200);
    expect((await accountRoute.POST(request(path, { action: "update-niu-address", niuAddress: "广东省深圳市" }, account.cookie))).status).toBe(400);
    const mapSaved = await accountRoute.POST(request(path, { action: "update-niu-address", niuAddress: "浙江省杭州市" }, account.cookie));
    expect(mapSaved.status).toBe(200);
    expect(await mapSaved.json()).toEqual({ ok: true, niuAddress: "浙江省杭州市" });
    expect((await pool.query("SELECT niu_address FROM auth_users WHERE id=$1", [account.session.user.id])).rows[0].niu_address).toBe("浙江省杭州市");
  });

  it("rejects invalid account names without changing the stored name", async () => {
    const account = await login("invalid-names@example.com");
    const invalidNames = [
      ["one character", "牛"],
      ["more than sixteen characters", "一二三四五六七八九十一二三四五六七"],
      ["only whitespace", "   \t  "],
      ["a newline", "牛\n棚"],
      ["a C0 control character", "牛\u0007棚"],
      ["an invisible format character", "牛\u200B棚"],
    ];
    for (const [caseName, name] of invalidNames) {
      const response = await accountRoute.POST(request("/api/account", { action: "update-name", name }, account.cookie));
      expect(response.status, caseName).toBe(400);
      expect((await response.json()).error).toMatch(/昵称/);
    }
    expect((await pool.query("SELECT name FROM auth_users WHERE id=$1", [account.session.user.id])).rows[0].name).toBe("");
  });

  it("normalizes and persists a Chinese resident name without changing the NIU ID", async () => {
    const account = await login("chinese-name@example.com");
    await pool.query(`UPDATE auth_users SET "updatedAt"=NOW()-INTERVAL '1 day' WHERE id=$1`, [account.session.user.id]);
    const before = (await pool.query<{ name: string; public_number: number; updatedAt: Date }>(
      `SELECT name,public_number,"updatedAt" FROM auth_users WHERE id=$1`,
      [account.session.user.id],
    )).rows[0];

    const response = await accountRoute.POST(request("/api/account", { action: "update-name", name: "  牛人   天天开心  " }, account.cookie));
    expect(response.status, JSON.stringify(await response.clone().json())).toBe(200);
    expect(await response.json()).toEqual({ ok: true, name: "牛人 天天开心" });

    const after = (await pool.query<{ name: string; public_number: number; updatedAt: Date }>(
      `SELECT name,public_number,"updatedAt" FROM auth_users WHERE id=$1`,
      [account.session.user.id],
    )).rows[0];
    expect(after.name).toBe("牛人 天天开心");
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
    expect(after.public_number).toBe(before.public_number);
    const profile = await accountRoute.GET(request("/api/account", undefined, account.cookie));
    expect(await profile.json()).toMatchObject({ user: { name: "牛人 天天开心", publicNumber: before.public_number } });
  });

  it("accepts English and duplicate resident names", async () => {
    const english = await login("english-name@example.com");
    const first = await login("duplicate-name-one@example.com");
    const second = await login("duplicate-name-two@example.com");
    expect((await accountRoute.POST(request("/api/account", { action: "update-name", name: "Happy Calf" }, english.cookie))).status).toBe(200);
    expect((await accountRoute.POST(request("/api/account", { action: "update-name", name: "同名小牛" }, first.cookie))).status).toBe(200);
    expect((await accountRoute.POST(request("/api/account", { action: "update-name", name: "同名小牛" }, second.cookie))).status).toBe(200);
    expect((await pool.query("SELECT COUNT(*)::integer AS count FROM auth_users WHERE name='同名小牛'")).rows[0].count).toBe(2);
  });

  it("grants stable honors idempotently and isolates ownership between accounts", async () => {
    const first = await login("honor-owner-one@example.com");
    const second = await login("honor-owner-two@example.com");
    expect((await accountHonors.getUserHonors(first.session.user.id)).map((honor) => honor.id)).toEqual(["first_resident"]);
    expect((await accountHonors.getUserHonors(second.session.user.id)).map((honor) => honor.id)).toEqual(["first_resident"]);

    expect(await accountHonors.grantUserHonor({ userId: first.session.user.id, honorId: "chat", source: "integration-test" })).toMatchObject({ granted: true });
    expect(await accountHonors.grantUserHonor({ userId: first.session.user.id, honorId: "chat", source: "integration-test" })).toMatchObject({ granted: false });
    expect(await accountHonors.grantUserHonor({ userId: first.session.user.id, honorId: "left_a_mark", source: "integration-test" })).toMatchObject({ granted: true });
    expect(await accountHonors.grantUserHonor({ userId: first.session.user.id, honorId: "shanghai_pickem_bronze", source: "integration-test" })).toMatchObject({ granted: true });
    await expect(accountHonors.grantUserHonor({ userId: first.session.user.id, honorId: "unknown-honor", source: "integration-test" })).rejects.toMatchObject({ status: 400 });
    expect((await accountHonors.getUserHonors(first.session.user.id)).map((honor) => honor.id)).toContain("chat");
    expect((await accountHonors.getUserHonors(second.session.user.id)).map((honor) => honor.id)).not.toContain("chat");

    await accountHonors.saveUserHonorDisplay(first.session, ["chat", "left_a_mark", "shanghai_pickem_bronze"]);
    await pool.query("DELETE FROM auth_users WHERE id=$1", [first.session.user.id]);
    expect((await pool.query("SELECT 1 FROM user_honors WHERE user_id=$1", [first.session.user.id])).rowCount).toBe(0);
    expect((await pool.query("SELECT 1 FROM user_honor_display WHERE user_id=$1", [first.session.user.id])).rowCount).toBe(0);
  });

  it("preserves legacy residence honor grants and display slots when applying the honor migration", async () => {
    const account = await login("legacy-resident-honor@example.com");
    await pool.query(
      "INSERT INTO user_honors (user_id,honor_id,source) VALUES ($1,'first-resident','legacy-test')",
      [account.session.user.id],
    );
    await pool.query(
      "INSERT INTO user_honor_display (user_id,honor_id,slot) VALUES ($1,'first-resident',1)",
      [account.session.user.id],
    );
    await pool.query(await readFile("deploy/postgres/021-account-honors.sql", "utf8"));
    expect(await accountHonors.getUserHonorDisplay(account.session.user.id)).toEqual(["first_resident"]);
    expect((await pool.query("SELECT 1 FROM user_honors WHERE user_id=$1 AND honor_id='first-resident'", [account.session.user.id])).rowCount).toBe(0);
  });

  it("validates and transactionally preserves honor display order", async () => {
    const account = await login("honor-display@example.com");
    const other = await login("honor-display-other@example.com");
    for (const honorId of ["chat", "predict", "watch", "star", "oracle", "companion", "anniversary", "event", "regular"]) {
      await accountHonors.grantUserHonor({ userId: account.session.user.id, honorId, source: "integration-test" });
    }

    expect(await accountHonors.saveUserHonorDisplay(account.session, [])).toEqual([]);
    expect(await accountHonors.saveUserHonorDisplay(account.session, ["first_resident", "chat", "predict", "watch", "star", "oracle", "companion", "anniversary"])).toEqual(["first_resident", "chat", "predict", "watch", "star", "oracle", "companion", "anniversary"]);
    expect(await accountHonors.saveUserHonorDisplay(account.session, ["star", "chat", "predict"])).toEqual(["star", "chat", "predict"]);
    expect(await accountHonors.getUserHonorDisplay(account.session.user.id)).toEqual(["star", "chat", "predict"]);
    expect((await pool.query("SELECT honor_id,slot FROM user_honor_display WHERE user_id=$1 ORDER BY slot", [account.session.user.id])).rows).toEqual([
      { honor_id: "star", slot: 1 }, { honor_id: "chat", slot: 2 }, { honor_id: "predict", slot: 3 },
    ]);

    await expect(accountHonors.saveUserHonorDisplay(account.session, ["chat", "chat"])).rejects.toMatchObject({ status: 400 });
    await expect(accountHonors.saveUserHonorDisplay(account.session, ["unknown-honor"])).rejects.toMatchObject({ status: 400 });
    await expect(accountHonors.saveUserHonorDisplay(other.session, ["chat"])).rejects.toMatchObject({ status: 403 });
    await expect(accountHonors.saveUserHonorDisplay(account.session, ["first_resident", "chat", "predict", "watch", "star", "oracle", "companion", "anniversary", "event"])).rejects.toMatchObject({ status: 400 });
    expect(await accountHonors.getUserHonorDisplay(account.session.user.id)).toEqual(["star", "chat", "predict"]);
    expect(await accountHonors.getUserHonorDisplay(other.session.user.id)).toEqual([]);

    expect(await accountHonors.saveUserHonorDisplay(account.session, ["chat"])).toEqual(["chat"]);
    expect(await accountHonors.getUserHonorDisplay(account.session.user.id)).toEqual(["chat"]);
    await accountHonors.revokeUserHonor(account.session.user.id, "chat");
    expect(await accountHonors.getUserHonorDisplay(account.session.user.id)).toEqual([]);
  });

  it("protects the honor display action and returns persisted honors from GET", async () => {
    const account = await login("honor-api@example.com");
    await accountHonors.grantUserHonor({ userId: account.session.user.id, honorId: "chat", source: "integration-test" });
    await accountHonors.grantUserHonor({ userId: account.session.user.id, honorId: "predict", source: "integration-test" });

    expect((await accountRoute.POST(request("/api/account", { action: "update-honor-display", honorIds: ["chat"] }))).status).toBe(401);
    const foreign = request("/api/account", { action: "update-honor-display", honorIds: ["chat"] }, account.cookie);
    foreign.headers.set("origin", "https://foreign.example");
    expect((await accountRoute.POST(foreign)).status).toBe(403);
    expect((await accountRoute.POST(request("/api/account", { action: "update-honor-display", honorIds: ["chat", "chat"] }, account.cookie))).status).toBe(400);
    expect((await accountRoute.POST(request("/api/account", { action: "update-honor-display", honorIds: ["anniversary"] }, account.cookie))).status).toBe(403);

    const saved = await accountRoute.POST(request("/api/account", { action: "update-honor-display", honorIds: ["predict", "chat"] }, account.cookie));
    expect(saved.status, JSON.stringify(await saved.clone().json())).toBe(200);
    expect(await saved.json()).toEqual({ ok: true, honorIds: ["predict", "chat"] });
    const profile = await accountRoute.GET(request("/api/account", undefined, account.cookie));
    expect(await profile.json()).toMatchObject({
      honors: {
        owned: expect.arrayContaining([expect.objectContaining({ id: "first_resident" }), expect.objectContaining({ id: "chat" }), expect.objectContaining({ id: "predict" })]),
        display: ["predict", "chat"],
      },
    });

    const attemptedOtherUser = await accountRoute.POST(request("/api/account", { action: "update-honor-display", honorIds: [], userId: "someone-else" }, account.cookie));
    expect(attemptedOtherUser.status).toBe(400);
  });

  it("returns owned and locked public honors without creating locked ownership rows", async () => {
    const account = await login("honor-collection@example.com");
    const owned = (await accountHonors.getUserHonors(account.session.user.id))[0];
    const response = await accountRoute.GET(request("/api/account", undefined, account.cookie));
    const data = await response.json();
    expect(data.honors.collection).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "first_resident", owned: true, unlockedAt: owned.unlockedAt }),
      expect.objectContaining({ id: "shanghai_pickem_bronze", owned: false, unlockDescription: "参与 2026 上海冠军赛竞猜" }),
      expect.objectContaining({ id: "checkin_30", owned: false, unlockDescription: "累计打卡 30 天", progress: { current: 0, target: 30, unit: "天" } }),
    ]));
    expect(data.honors.collection.some((honor: { id: string }) => honor.id === "left_a_mark")).toBe(false);
    expect((await pool.query("SELECT honor_id FROM user_honors WHERE user_id=$1", [account.session.user.id])).rows.map((row) => row.honor_id)).toEqual(["first_resident"]);
  });

  it("uses actual ownership for 18-day check-in progress", async () => {
    const account = await login("honor-progress@example.com");
    const userId = account.session.user.id;
    await pool.query("INSERT INTO user_checkins (user_id,checkin_date) SELECT $1,'2026-09-14'::date - series.day FROM generate_series(0,17) AS series(day)", [userId]);
    await accountHonors.grantUserHonor({ userId, honorId: "checkin_7", source: "integration-test" });
    const data = await (await accountRoute.GET(request("/api/account", undefined, account.cookie))).json();
    const byId = new Map<string, { owned: boolean; progress: unknown }>(data.honors.collection.map((honor: { id: string }) => [honor.id, honor]));
    expect(byId.get("checkin_7")).toMatchObject({ owned: true, progress: null });
    expect(byId.get("checkin_30")).toMatchObject({ owned: false, progress: { current: 18, target: 30, unit: "天" } });
    expect(byId.get("checkin_100")).toMatchObject({ owned: false, progress: { current: 18, target: 100, unit: "天" } });
    expect(byId.get("checkin_365")).toMatchObject({ owned: false, progress: { current: 18, target: 365, unit: "天" } });
    await expect(accountHonors.saveUserHonorDisplay(account.session, ["checkin_30"])).rejects.toMatchObject({ status: 403 });
  });

  it("redacts secret honor definitions before sending a collection to the client", async () => {
    const secret = { id: "secret-test", label: "真正名称", english: "REAL SECRET", type: "medal", shape: "square", imageUrl: "/secret-image.png", unlockDescription: "真正秘密条件", secret: true } as const;
    const locked = accountHonors.buildUserHonorCollection([], 0, [secret]);
    expect(locked).toMatchObject([{ id: "hidden-honor-0", label: "隐藏荣誉", english: "HIDDEN HONOR", unlockDescription: "解锁后揭晓", owned: false }]);
    expect(locked[0].imageUrl).toBeUndefined();
    expect(JSON.stringify(locked)).not.toMatch(/secret-test|真正名称|REAL SECRET|secret-image|真正秘密条件/);
    const owned = accountHonors.buildUserHonorCollection([{ id: "secret-test", unlockedAt: "2026-09-14T00:00:00.000Z", source: "test" }], 0, [secret]);
    expect(owned).toMatchObject([{ id: "secret-test", label: "真正名称", english: "REAL SECRET", imageUrl: "/secret-image.png", unlockDescription: "真正秘密条件", owned: true }]);
  });

  it("persists a normalized avatar and serves it from an immutable versioned URL", async () => {
    const account = await login("avatar@example.com");
    const source = await sharp({ create: { width: 180, height: 120, channels: 3, background: "#d9824b" } }).png().toBuffer();
    const uploaded = await avatarRoute.POST(avatarRequest(new File([source], "avatar.png", { type: "image/png" }), account.cookie));
    expect(uploaded.status, JSON.stringify(await uploaded.clone().json())).toBe(200);
    const { avatarUrl } = await uploaded.json() as { avatarUrl: string };
    expect(avatarUrl).toMatch(/^\/api\/account\/avatar\/[a-f0-9]{32}$/);

    const profile = await accountRoute.GET(request("/api/account", undefined, account.cookie));
    expect(await profile.json()).toMatchObject({ user: { avatarUrl } });
    const version = avatarUrl.split("/").pop()!;
    const image = await avatarImageRoute.GET(new Request(`http://localhost:3000${avatarUrl}`), { params: Promise.resolve({ version }) });
    expect(image.status).toBe(200);
    expect(image.headers.get("content-type")).toBe("image/webp");
    expect(image.headers.get("cache-control")).toContain("immutable");
    const metadata = await sharp(Buffer.from(await image.arrayBuffer())).metadata();
    expect([metadata.width, metadata.height, metadata.format]).toEqual([512, 512, "webp"]);
    expect((await pool.query("SELECT COUNT(*)::integer AS count FROM auth_user_avatars")).rows[0].count).toBe(1);
    expect((await pool.query("SELECT action FROM auth_audit_events WHERE user_id=$1", [account.session.user.id])).rows).toContainEqual({ action: "avatar-update" });

    const foreign = await avatarRoute.POST(avatarRequest(new File([source], "avatar.png", { type: "image/png" }), account.cookie, "https://foreign.example"));
    expect(foreign.status).toBe(403);
  });

  it("keeps an unmerged import available for later", async () => {
    const source = anonymous();
    await pool.query("INSERT INTO niuren_notes (device_id_hash,content) VALUES ($1,'保留为匿名记录')", [source.deviceHash]);
    const account = await login("skip-import@example.com", source.cookie);
    expect(await accounts.pendingImports(account.session.user.id)).toHaveLength(1);

    expect(await accounts.pendingImports(account.session.user.id)).toHaveLength(1);
    expect((await accounts.accountItems(account.session.user.id, "notes", 0)).items).toHaveLength(0);
    expect((await pool.query("SELECT content FROM niuren_notes WHERE device_id_hash=$1", [source.deviceHash])).rows).toEqual([{ content: "保留为匿名记录" }]);
    expect((await pool.query("SELECT kind FROM interaction_identities WHERE id=$1", [source.deviceHash])).rows[0].kind).toBe("anonymous");
  });

  it("merges all eight tables, favors anonymous scores, preserves content and deduplicates reactions", async () => {
    const account = await login("merge@example.com");
    const source = anonymous();
    await pool.query("INSERT INTO interaction_identities (id,kind) VALUES ($1,'anonymous')", [source.deviceHash]);
    await pool.query("INSERT INTO auth_pending_imports (user_id,anonymous_hash) VALUES ($1,$2)", [account.session.user.id, source.deviceHash]);
    for (const [table, key] of [["ratings", "person_id"], ["event_ratings", "event_id"]]) {
      await pool.query(`INSERT INTO ${table} (${key},device_id_hash,score) VALUES ('target',$1,2),('target',$2,5)`, [account.hash, source.deviceHash]);
    }
    await pool.query("INSERT INTO person_comments (person_id,device_id_hash,content,status) VALUES ('target',$1,'人物留言','rejected')", [source.deviceHash]);
    await pool.query("INSERT INTO event_comments (event_id,device_id_hash,content,status) VALUES ('target',$1,'事件留言','pending')", [source.deviceHash]);
    const note = (await pool.query("INSERT INTO niuren_notes (device_id_hash,nickname,content,status) VALUES ($1,'旧昵称','旧便利贴','approved') RETURNING id", [source.deviceHash])).rows[0].id;
    await pool.query("INSERT INTO niuren_note_likes (note_id,device_id_hash) VALUES ($1,$2),($1,$3)", [note, source.deviceHash, account.hash]);
    const hot = "a".repeat(64);
    await pool.query("INSERT INTO danmu_hot_items (id,display_content,status,first_seen_date,last_seen_date) VALUES ($1,'测试弹幕','published',CURRENT_DATE,CURRENT_DATE)", [hot]);
    for (const table of ["danmu_hot_likes", "danmu_hot_favorites"]) await pool.query(`INSERT INTO ${table} (item_id,device_id_hash) VALUES ($1,$2),($1,$3)`, [hot, source.deviceHash, account.hash]);
    await accounts.mergeAnonymousData(account.session, source.deviceHash);
    await accounts.mergeAnonymousData(account.session, source.deviceHash);
    for (const definition of Object.values(accounts.accountSections)) expect((await pool.query(`SELECT COUNT(*)::integer AS count FROM ${definition.table} WHERE device_id_hash=$1`, [source.deviceHash])).rows[0].count).toBe(0);
    expect((await pool.query("SELECT rating_count,rating_sum FROM rating_aggregates WHERE person_id='target'")).rows[0]).toEqual({ rating_count: 1, rating_sum: 5 });
    expect((await pool.query("SELECT rating_count,rating_sum FROM event_rating_aggregates WHERE event_id='target'")).rows[0]).toEqual({ rating_count: 1, rating_sum: 5 });
    expect((await pool.query("SELECT nickname,content,status,like_count FROM niuren_notes WHERE id=$1", [note])).rows[0]).toEqual({ nickname: "旧昵称", content: "旧便利贴", status: "approved", like_count: 1 });
    expect((await pool.query("SELECT like_count,favorite_count FROM danmu_hot_items WHERE id=$1", [hot])).rows[0]).toEqual({ like_count: 1, favorite_count: 1 });
    expect((await pool.query("SELECT COUNT(*)::integer AS count FROM auth_audit_events WHERE action='merge'")).rows[0].count).toBe(1);
  });

  it("requires proven anonymous ownership and prevents a second account claiming a merged identity", async () => {
    const first = await login("a@example.com");
    const second = await login("b@example.com");
    const source = anonymous();
    await pool.query("INSERT INTO interaction_identities(id,kind) VALUES ($1,'anonymous')", [source.deviceHash]);
    await expect(accounts.mergeAnonymousData(first.session, source.deviceHash)).rejects.toMatchObject({ status: 409 });
    await pool.query("INSERT INTO auth_pending_imports(user_id,anonymous_hash) VALUES ($1,$3),($2,$3)", [first.session.user.id, second.session.user.id, source.deviceHash]);
    await accounts.mergeAnonymousData(first.session, source.deviceHash);
    await expect(accounts.mergeAnonymousData(second.session, source.deviceHash)).rejects.toMatchObject({ status: 409 });
  });

  it("allows deleting owned content only and cascades other visitors' likes", async () => {
    const account = await login("delete-content@example.com");
    const other = anonymous();
    const note = (await pool.query("INSERT INTO niuren_notes(device_id_hash,content) VALUES ($1,'保留其他人的便利贴'),($2,'删除自己的便利贴') RETURNING id", [other.deviceHash, account.hash])).rows;
    await expect(accounts.deleteAccountContent(account.session, "notes", note[0].id)).rejects.toMatchObject({ status: 404 });
    await pool.query("INSERT INTO niuren_note_likes(note_id,device_id_hash) VALUES ($1,$2)", [note[1].id, other.deviceHash]);
    await accounts.deleteAccountContent(account.session, "notes", note[1].id);
    expect((await pool.query("SELECT * FROM niuren_note_likes")).rows).toHaveLength(0);
    expect((await pool.query("SELECT * FROM niuren_notes")).rows).toHaveLength(1);
  });

  it("requires a fresh email code to delete an account and preserves unclaimed anonymous data", async () => {
    const source = anonymous();
    const account = await login("erase@example.com", source.cookie);
    await pool.query("INSERT INTO ratings(person_id,device_id_hash,score) VALUES ('target',$1,4),('other',$2,2)", [account.hash, source.deviceHash]);
    await pool.query("INSERT INTO niuren_notes(device_id_hash,content) VALUES ($1,'账号便利贴'),($2,'尚未认领的便利贴')", [account.hash, source.deviceHash]);
    const invalid = await accountRoute.POST(request("/api/account", { action: "delete-account", otp: "000000" }, account.cookie));
    expect(invalid.status).toBe(400);
    await pool.query("DELETE FROM auth_request_limits");
    const sent = await authentication("email-otp/send-verification-otp", { email: "erase@example.com", type: "sign-in" }, account.cookie);
    expect(sent.status).toBe(200);
    const deleted = await accountRoute.POST(request("/api/account", { action: "delete-account", otp: mail.get("erase@example.com") }, account.cookie));
    expect(deleted.status, JSON.stringify(await deleted.clone().json())).toBe(200);
    expect((await pool.query("SELECT * FROM auth_users")).rows).toHaveLength(0);
    expect((await pool.query("SELECT * FROM auth_sessions")).rows).toHaveLength(0);
    expect((await pool.query("SELECT rating_count,rating_sum FROM rating_aggregates WHERE person_id='target'")).rows[0]).toEqual({ rating_count: 0, rating_sum: 0 });
    expect((await pool.query("SELECT device_id_hash FROM niuren_notes")).rows).toEqual([{ device_id_hash: source.deviceHash }]);
    await pool.query("DELETE FROM auth_request_limits");
    const recreated = await login("erase@example.com", source.cookie);
    expect(recreated.session.user.id).not.toBe(account.session.user.id);
    expect((await accounts.accountProfile(recreated.session.user.id)).publicNumber).toBe(2600101);
  });

  it("enforces database cooldown and single-use OTP, and blocks email change endpoints", async () => {
    const sent = await authentication("email-otp/send-verification-otp", { email: "otp@example.com", type: "sign-in" });
    expect(sent.status).toBe(200);
    const repeated = await authentication("email-otp/send-verification-otp", { email: "OTP@example.com", type: "sign-in" });
    expect(repeated.status).toBe(429);
    expect(Number(repeated.headers.get("retry-after"))).toBeGreaterThan(0);
    const otp = mail.get("otp@example.com")!;
    const stored = (await pool.query("SELECT value FROM auth_verifications")).rows[0].value;
    expect(stored).not.toContain(otp);
    const cookie = cookies(sent);
    expect((await authentication("sign-in/email-otp", { email: "otp@example.com", otp }, cookie)).status).toBe(200);
    expect((await authentication("sign-in/email-otp", { email: "otp@example.com", otp }, cookie)).status).toBe(400);
    expect((await authentication("change-email", { email: "other@example.com" }, cookie)).status).toBe(404);
  });

  it("revokes sessions on ban and checks revoked sessions again inside mutations", async () => {
    const account = await login("ban@example.com");
    await accounts.setAccountBan(account.session.user.id, true, "test-admin");
    expect(await accounts.accountSession(new Headers({ cookie: account.cookie }))).toBeNull();
    await expect(accounts.deleteAccountContent(account.session, "notes", "1")).rejects.toMatchObject({ status: 401 });
    await accounts.setAccountBan(account.session.user.id, false, "test-admin");
    expect(await accounts.accountSession(new Headers({ cookie: account.cookie }))).toBeNull();
  });

  it("keeps other devices signed in on local logout and revokes every device on global logout", async () => {
    const first = await login("sessions@example.com");
    await pool.query("DELETE FROM auth_request_limits");
    const second = await login("sessions@example.com");
    expect(second.session.user.id).toBe(first.session.user.id);
    const duration = new Date(first.session.session.expiresAt).getTime() - new Date(first.session.session.createdAt).getTime();
    expect(duration).toBeGreaterThanOrEqual(30 * 86400 * 1000 - 1000);
    expect(duration).toBeLessThanOrEqual(30 * 86400 * 1000);
    await accounts.revokeSessions(first.session, false);
    expect(await accounts.accountSession(new Headers({ cookie: first.cookie }))).toBeNull();
    expect(await accounts.accountSession(new Headers({ cookie: second.cookie }))).not.toBeNull();
    await accounts.revokeSessions(second.session, true);
    expect((await pool.query("SELECT * FROM auth_sessions")).rows).toHaveLength(0);
  });

  it("expires OTPs, caps wrong guesses, and rejects foreign origins before sending mail", async () => {
    const email = "expiry@example.com";
    const foreign = request("/api/auth/email-otp/send-verification-otp", { email, type: "sign-in" });
    foreign.headers.set("origin", "https://foreign.example");
    expect((await authRoute.POST(foreign, { params: Promise.resolve({ all: ["email-otp", "send-verification-otp"] }) })).status).toBe(403);
    expect(mail.size).toBe(0);
    await authentication("email-otp/send-verification-otp", { email, type: "sign-in" });
    const otp = mail.get(email)!;
    const wrong = otp === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect((await authentication("sign-in/email-otp", { email, otp: wrong })).status).toBe(400);
    expect((await authentication("sign-in/email-otp", { email, otp })).ok).toBe(false);
    await pool.query("DELETE FROM auth_request_limits");
    await authentication("email-otp/send-verification-otp", { email, type: "sign-in" });
    await pool.query('UPDATE auth_verifications SET "expiresAt"=NOW()-INTERVAL \'1 second\'');
    expect((await authentication("sign-in/email-otp", { email, otp: mail.get(email) })).ok).toBe(false);
  });

  it("rolls back a failed import without retiring the anonymous identity", async () => {
    const account = await login("rollback@example.com");
    const source = anonymous();
    await pool.query("INSERT INTO interaction_identities(id,kind) VALUES ($1,'anonymous')", [source.deviceHash]);
    await pool.query("INSERT INTO auth_pending_imports(user_id,anonymous_hash) VALUES ($1,$2)", [account.session.user.id, source.deviceHash]);
    await pool.query("INSERT INTO ratings(person_id,device_id_hash,score) VALUES ('rollback',$1,5)", [source.deviceHash]);
    await pool.query("ALTER TABLE auth_audit_events ADD CONSTRAINT test_reject_merge CHECK (action <> 'merge')");
    try {
      await expect(accounts.mergeAnonymousData(account.session, source.deviceHash)).rejects.toThrow();
      expect((await pool.query("SELECT device_id_hash FROM ratings")).rows[0].device_id_hash).toBe(source.deviceHash);
      expect((await pool.query("SELECT kind FROM interaction_identities WHERE id=$1", [source.deviceHash])).rows[0].kind).toBe("anonymous");
    } finally { await pool.query("ALTER TABLE auth_audit_events DROP CONSTRAINT test_reject_merge"); }
    await accounts.mergeAnonymousData(account.session, source.deviceHash);
    expect((await accounts.accountItems(account.session.user.id, "personRatings", 0)).items).toHaveLength(1);
  });

  it("serializes migration with an in-flight anonymous rating and retires subsequent writes", async () => {
    const account = await login("race@example.com");
    const source = anonymous();
    await pool.query("INSERT INTO interaction_identities(id,kind) VALUES ($1,'anonymous')", [source.deviceHash]);
    await pool.query("INSERT INTO auth_pending_imports(user_id,anonymous_hash) VALUES ($1,$2)", [account.session.user.id, source.deviceHash]);
    const guard = await import("@/lib/interaction-guard");
    const writer = await pool.connect();
    await writer.query("BEGIN");
    await guard.lockInteractionWrite(writer, source.deviceHash);
    const migrating = accounts.mergeAnonymousData(account.session, source.deviceHash);
    await writer.query("INSERT INTO ratings(person_id,device_id_hash,score) VALUES ('concurrent',$1,4)", [source.deviceHash]);
    await writer.query("COMMIT"); writer.release();
    await migrating;
    expect((await accounts.accountItems(account.session.user.id, "personRatings", 0)).items[0].score).toBe(4);
    const ratings = await import("@/lib/rating-server");
    await expect(ratings.saveRating("concurrent", source.deviceHash, 1)).rejects.toThrow("no longer writable");
  });
});

describe("event sticker acquisition with PostgreSQL", () => {
  it("grants only after a logged-in rating and an approved comment on the same event", async () => {
    const account = await login("event-sticker@example.com");
    const eventId = "event_mtenmsde";
    await pool.query("INSERT INTO event_ratings (event_id,device_id_hash,score) VALUES ($1,$2,5)", [eventId, account.hash]);
    await pool.query("INSERT INTO event_comments (event_id,device_id_hash,content,status) VALUES ($1,$2,'活动留言','pending')", [eventId, account.hash]);

    const pending = await pool.connect();
    await pending.query("BEGIN");
    expect(await eventStickers.grantEventStickerForAccount(pending, {
      userId: account.session.user.id, deviceHash: account.hash, eventId,
    })).toBeNull();
    await pending.query("COMMIT");
    pending.release();

    await pool.query("UPDATE event_comments SET status='approved', reviewed_at=NOW() WHERE event_id=$1 AND device_id_hash=$2", [eventId, account.hash]);
    const approved = await pool.connect();
    await approved.query("BEGIN");
    expect(await eventStickers.grantEventStickerForAccount(approved, {
      userId: account.session.user.id, deviceHash: account.hash, eventId,
    })).toBe(eventId);
    expect(await eventStickers.grantEventStickerForAccount(approved, {
      userId: account.session.user.id, deviceHash: account.hash, eventId,
    })).toBeNull();
    await approved.query("COMMIT");
    approved.release();

    const profile = await (await accountRoute.GET(request("/api/account", undefined, account.cookie))).json();
    const unlocked = profile.honors.collection.find((honor: { id: string }) => honor.id === eventId);
    expect(unlocked.owned).toBe(true);
    expect(unlocked.requirements).toBeUndefined();
    const locked = profile.honors.collection.find((honor: { id: string }) => honor.id === "event_mtengzhh");
    expect(locked.requirements).toEqual([
      { label: "行程评分", done: false },
      { label: "留言审核通过", done: false },
    ]);
  });

  it("reconciles stickers after anonymous rating and approved comment are merged", async () => {
    const account = await login("event-sticker-merge@example.com");
    const source = anonymous();
    const eventId = "event_demo_001";
    await pool.query("INSERT INTO interaction_identities (id,kind) VALUES ($1,'anonymous')", [source.deviceHash]);
    await pool.query("INSERT INTO auth_pending_imports (user_id,anonymous_hash) VALUES ($1,$2)", [account.session.user.id, source.deviceHash]);
    await pool.query("INSERT INTO event_ratings (event_id,device_id_hash,score) VALUES ($1,$2,4)", [eventId, source.deviceHash]);
    await pool.query("INSERT INTO event_comments (event_id,device_id_hash,content,status,reviewed_at) VALUES ($1,$2,'匿名留言','approved',NOW())", [eventId, source.deviceHash]);

    await accounts.mergeAnonymousData(account.session, source.deviceHash);

    const honor = await pool.query("SELECT honor_id FROM user_honors WHERE user_id=$1 AND honor_id=$2", [account.session.user.id, eventId]);
    expect(honor.rowCount).toBe(1);
    const sourceRows = await pool.query("SELECT 1 FROM event_ratings WHERE device_id_hash=$1", [source.deviceHash]);
    expect(sourceRows.rowCount).toBe(0);
  });
});

describe("event sticker approval paths with PostgreSQL", () => {
  async function pendingEventInteraction(email: string, eventId: string) {
    const account = await login(email);
    await pool.query("INSERT INTO event_ratings (event_id,device_id_hash,score) VALUES ($1,$2,5)", [eventId, account.hash]);
    const comment = await pool.query<{ id: string }>(
      "INSERT INTO event_comments (event_id,device_id_hash,content,status) VALUES ($1,$2,'待审核留言','pending') RETURNING id::text",
      [eventId, account.hash],
    );
    return { account, commentId: comment.rows[0].id };
  }

  it("unlocks from the rating write when an approved comment already exists", async () => {
    const account = await login("event-sticker-rating@example.com");
    const eventId = "event_demo_004";
    await pool.query("INSERT INTO event_comments (event_id,device_id_hash,content,status,reviewed_at) VALUES ($1,$2,'已审核留言','approved',NOW())", [eventId, account.hash]);
    const result = await eventRatings.saveEventRating(eventId, account.hash, 5, account.session);
    expect(result.unlockedHonor).toEqual({ id: eventId, label: "不问深冬" });
    const honor = await pool.query("SELECT 1 FROM user_honors WHERE user_id=$1 AND honor_id=$2", [account.session.user.id, eventId]);
    expect(honor.rowCount).toBe(1);
  });

  it("grants when a single event comment is approved", async () => {
    const eventId = "event_mviv1syp";
    const { account, commentId } = await pendingEventInteraction("event-sticker-approve@example.com", eventId);
    expect(await eventComments.reviewEventComment(commentId, "approved", "test-admin")).toBe(true);
    const honor = await pool.query("SELECT 1 FROM user_honors WHERE user_id=$1 AND honor_id=$2", [account.session.user.id, eventId]);
    expect(honor.rowCount).toBe(1);
  });

  it("backfills existing eligible accounts with the preview/apply scripts", async () => {
    const account = await login("event-sticker-backfill@example.com");
    const pending = await login("event-sticker-backfill-pending@example.com");
    const banned = await login("event-sticker-backfill-banned@example.com");
    const eventId = "event_demo_002";
    await pool.query("INSERT INTO event_ratings (event_id,device_id_hash,score) VALUES ($1,$2,4)", [eventId, account.hash]);
    await pool.query("INSERT INTO event_comments (event_id,device_id_hash,content,status,reviewed_at) VALUES ($1,$2,'历史留言','approved',NOW())", [eventId, account.hash]);
    for (const [member, status] of [[pending, "pending"], [banned, "approved"]] as const) {
      await pool.query("INSERT INTO event_ratings (event_id,device_id_hash,score) VALUES ($1,$2,4)", [eventId, member.hash]);
      await pool.query("INSERT INTO event_comments (event_id,device_id_hash,content,status) VALUES ($1,$2,'历史留言',$3)", [eventId, member.hash, status]);
    }
    await pool.query("UPDATE auth_users SET banned=true WHERE id=$1", [banned.session.user.id]);

    const preview = await pool.query<{ event_id: string; new_grants: string | number }>(
      await readFile("scripts/sql/event-stickers/10-preview.sql", "utf8"),
    );
    const row = preview.rows.find((entry) => entry.event_id === eventId);
    expect(Number(row?.new_grants ?? 0)).toBe(1);

    const applySql = await readFile("scripts/sql/event-stickers/20-apply.sql", "utf8");
    await pool.query(applySql);
    const first = await pool.query("SELECT unlocked_at, source, metadata FROM user_honors WHERE user_id=$1 AND honor_id=$2", [account.session.user.id, eventId]);
    expect(first.rowCount).toBe(1);
    await pool.query(applySql);
    const second = await pool.query("SELECT unlocked_at, source, metadata FROM user_honors WHERE user_id=$1 AND honor_id=$2", [account.session.user.id, eventId]);
    expect(second.rowCount).toBe(1);
    expect(second.rows).toEqual(first.rows);
    const ineligible = await pool.query("SELECT 1 FROM user_honors WHERE user_id=ANY($1::text[]) AND honor_id=$2", [[pending.session.user.id, banned.session.user.id], eventId]);
    expect(ineligible.rowCount).toBe(0);
  });

  it("grants when event comments are approved in a bulk moderation action", async () => {
    const eventId = "event_mvfeyu5b";
    const { account, commentId } = await pendingEventInteraction("event-sticker-bulk@example.com", eventId);
    expect(await moderation.reviewModerationItems([{ id: commentId, source: "event" }], "approved", "test-admin")).toBe(1);
    const honor = await pool.query("SELECT 1 FROM user_honors WHERE user_id=$1 AND honor_id=$2", [account.session.user.id, eventId]);
    expect(honor.rowCount).toBe(1);
  });
});

it("uses a real OTP session for admin APIs and rejects client role escalation", async () => {
  const account = await login("site-admin@example.com");
  expect((await pool.query("SELECT role FROM auth_users WHERE id=$1", [account.session.user.id])).rows[0].role).toBe("user");
  const escalation = await accountRoute.POST(request("/api/account", { action: "update-name", name: "普通用户", role: "admin" }, account.cookie));
  expect(escalation.status).toBe(400);
  const adminUsers = await import("@/app/api/manage/users/route");
  const originalEnvironment = process.env.NODE_ENV;
  vi.stubEnv("NODE_ENV", "production");
  try {
    expect((await adminUsers.GET(request("/api/manage/users"))).status).toBe(401);
    expect((await adminUsers.GET(request("/api/manage/users", undefined, account.cookie))).status).toBe(401);
    await pool.query("UPDATE auth_users SET role='admin' WHERE id=$1", [account.session.user.id]);
    const allowed = await adminUsers.GET(request("/api/manage/users", undefined, account.cookie));
    expect(allowed.status).toBe(200);
    expect((await allowed.json()).users).toEqual(expect.arrayContaining([expect.objectContaining({ id: account.session.user.id, role: "admin" })]));
    await pool.query("UPDATE auth_users SET role='user' WHERE id=$1", [account.session.user.id]);
    expect((await adminUsers.GET(request("/api/manage/users", undefined, account.cookie))).status).toBe(401);
  } finally { vi.stubEnv("NODE_ENV", originalEnvironment); }
});
