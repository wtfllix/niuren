import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import EmbeddedPostgres from "embedded-postgres";
import { NextRequest } from "next/server";
import type { Pool } from "pg";

const mail = vi.hoisted(() => new Map<string, string>());
vi.mock("@/lib/auth-mail", () => ({ sendLoginCode: async (email: string, otp: string) => { mail.set(email, otp); } }));

let postgres: EmbeddedPostgres;
let pool: Pool;
let authRoute: typeof import("@/app/api/auth/[...all]/route");
let accountRoute: typeof import("@/app/api/account/route");
let accounts: typeof import("@/lib/account-server");
let auth: typeof import("@/lib/auth");
let devices: typeof import("@/lib/rating-device");
let interaction: typeof import("@/lib/interaction-device");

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
  const database = await import("@/lib/database");
  pool = database.getDatabasePool()!;
  for (const file of (await readdir("deploy/postgres")).filter((name) => name.endsWith(".sql")).sort()) {
    await pool.query(await readFile(join("deploy/postgres", file), "utf8"));
  }
  authRoute = await import("@/app/api/auth/[...all]/route");
  accountRoute = await import("@/app/api/account/route");
  accounts = await import("@/lib/account-server");
  auth = await import("@/lib/auth");
  devices = await import("@/lib/rating-device");
  interaction = await import("@/lib/interaction-device");
}, 60000);

beforeEach(async () => {
  mail.clear();
  await pool.query(`TRUNCATE auth_identity_ids, interaction_identities, auth_audit_events, auth_request_limits,
    auth_rate_limits, auth_verifications, ratings, rating_aggregates, event_ratings, event_rating_aggregates,
    person_comments, event_comments, niuren_notes, danmu_hot_items RESTART IDENTITY CASCADE`);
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

describe("account lifecycle with PostgreSQL", () => {
  it("preserves the first device ID but leaves history anonymous until confirmation", async () => {
    const source = anonymous();
    await pool.query("INSERT INTO ratings (person_id,device_id_hash,score) VALUES ('person_demo_001',$1,5)", [source.deviceHash]);
    const account = await login("first@example.com", source.cookie);
    expect(account.session.user.id).toBe(source.deviceHash);
    expect(await accounts.accountProfile(account.session.user.id)).toEqual({ publicNumber: 2600100, revealNumber: true });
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
    expect(await accounts.accountProfile(first.session.user.id)).toEqual({ publicNumber: 2600100, revealNumber: false });
    await expect(pool.query("UPDATE auth_users SET public_number=2600999 WHERE id=$1", [first.session.user.id])).rejects.toThrow(/cannot be changed/);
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
