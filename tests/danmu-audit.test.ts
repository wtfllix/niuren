import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST as login } from "@/app/api/v1/danmu/audit/login/route";
import { POST as logout } from "@/app/api/v1/danmu/audit/logout/route";
import { POST as messages } from "@/app/api/v1/danmu/audit/messages/route";
import { GET as hot } from "@/app/api/v1/danmu/audit/hot/route";
import { AUDIT_SESSION_SECONDS, auditSessionCookieName, createAuditSessionValue, hasAuditSession } from "@/lib/danmu/audit-auth";
import { queryAuditHistory } from "@/lib/danmu/audit-server";
import { createStudioSessionValue, studioSessionCookieName } from "@/lib/danmu/studio-auth";

const origin = "https://niu123.net";
const room = "11111111-1111-1111-1111-111111111111";
const uid = "9223372036854775807";
const password = "audit-test-password";
const secret = "audit-only-test-secret-with-more-than-32-characters";
const token = "fixture-listener-token";
const now = Date.parse("2026-11-24T09:00:00Z");
const day = 24 * 60 * 60 * 1000;
const upstreamOrigin = "http://danmu-listener:3000";
const time = "2026-11-24T08:59:59.123456Z";
const row = (index: number) => ({
  ingest_id: `ffffffff-ffff-ffff-ffff-${String(100 - index).padStart(12, "0")}`,
  room_id: room, session_id: null, occurred_at: time, received_at: "2026-11-24T08:59:59.124Z",
  sender_uid: uid, sender_name: "private sender", content: "100%_\\ & + <img>",
});
const frequency = {
  room_id: room, window: "10s", threshold: 5, window_start: "2026-11-24T08:59:50.000Z",
  window_end: "2026-11-24T09:00:00.000Z", generated_at: "2026-11-24T09:00:00.010Z", total_messages: 12,
  users_truncated: true, contents_truncated: false,
  high_frequency_users: [{ sender_uid: uid, count: 6, last_occurred_at: time }],
  high_frequency_contents: [{ content: "100%_\\ & + <img>", count: 5, unique_sender_count: 3, last_occurred_at: time }],
};

function sessionCookie(value = createAuditSessionValue()) {
  return `${auditSessionCookieName}=${value}`;
}

function post(path: string, body: unknown, options: { cookie?: string; origin?: string; ip?: string } = {}) {
  return new NextRequest(`http://127.0.0.1:3000/api/v1/danmu/audit/${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json", Origin: options.origin ?? origin,
      "X-Real-IP": options.ip ?? "192.0.2.4", Cookie: options.cookie ?? sessionCookie(),
    },
    body: JSON.stringify(body),
  });
}

function getHot(query = "", cookie = sessionCookie()) {
  return new NextRequest(`${origin}/api/v1/danmu/audit/hot?${query}`, { headers: { Cookie: cookie } });
}

beforeEach(() => {
  for (const [key, value] of Object.entries({
    NODE_ENV: "production", NEXT_PUBLIC_SITE_URL: origin, DANMU_AUDIT_PASSWORD: password,
    DANMU_AUDIT_SESSION_SECRET: secret, DANMU_AUDIT_API_BASE_URL: upstreamOrigin, DANMU_AUDIT_API_TOKEN: token,
    DANMU_AUDIT_ROOM_ID: room, DANMU_STUDIO_PASSWORD: "studio-test-password", DANMU_STUDIO_SESSION_SECRET: secret,
  })) vi.stubEnv(key, value);
  globalThis.niurenAuditLimits?.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Danmu audit session", () => {
  it("sets only the independent secure, host-only, 30-day audit cookie and clears it on logout", async () => {
    const response = await login(post("login", { password }, { cookie: "" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const cookie = response.headers.get("set-cookie") ?? "";
    for (const attribute of [auditSessionCookieName, "Max-Age=2592000", "Path=/", "HttpOnly", "Secure", "SameSite=lax"]) {
      expect(cookie).toContain(attribute);
    }
    expect(cookie).not.toMatch(/domain=|audit-test-password/i);
    expect(hasAuditSession(new Headers({ Cookie: cookie.split(";")[0] }))).toBe(true);
    const signedOut = logout(post("logout", {}));
    expect(signedOut.status).toBe(200);
    expect(signedOut.headers.get("set-cookie")).toContain(`${auditSessionCookieName}=; Path=/; Max-Age=0`);
  });

  it("uses absolute expiration and invalidates on either credential change", () => {
    const value = createAuditSessionValue(now);
    const headers = new Headers({ Cookie: sessionCookie(value) });
    expect(hasAuditSession(headers, now + AUDIT_SESSION_SECONDS * 1000 - 1)).toBe(true);
    expect(hasAuditSession(headers, now + AUDIT_SESSION_SECONDS * 1000)).toBe(false);
    expect(hasAuditSession(new Headers({ Cookie: sessionCookie(value + "x") }), now)).toBe(false);
    vi.stubEnv("DANMU_AUDIT_PASSWORD", "changed-audit-password");
    expect(hasAuditSession(headers, now)).toBe(false);
    vi.stubEnv("DANMU_AUDIT_PASSWORD", password);
    vi.stubEnv("DANMU_AUDIT_SESSION_SECRET", "changed-audit-secret-with-over-32-characters");
    expect(hasAuditSession(headers, now)).toBe(false);
  });

  it.each(["DANMU_AUDIT_PASSWORD", "DANMU_AUDIT_SESSION_SECRET"])("fails closed without %s", async (key) => {
    const cookie = sessionCookie();
    vi.stubEnv(key, undefined);
    expect((await login(post("login", { password }, { cookie: "" }))).status).toBe(503);
    expect((await hot(getHot("", cookie))).status).toBe(401);
  });

  it("rejects foreign or missing Origin on POST routes", async () => {
    const missing = post("login", { password });
    missing.headers.delete("origin");
    expect((await login(missing)).status).toBe(403);
    const options = { origin: "https://foreign.test" };
    expect((await login(post("login", { password }, options))).status).toBe(403);
    expect(logout(post("logout", {}, options)).status).toBe(403);
    expect((await messages(post("messages", {}, options))).status).toBe(403);
  });

  it("rejects incorrect passwords and rate limits before checking a correct password", async () => {
    for (let index = 0; index < 8; index++) {
      const response = await login(post("login", { password: "wrong" }));
      expect(response.status).toBe(401);
      expect(response.headers.has("set-cookie")).toBe(false);
    }
    const blocked = await login(post("login", { password }));
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await login(post("login", { password }, { ip: "192.0.2.5" }))).status).toBe(200);
  });

  it("limits password length and enforces body size without trusting Content-Length", async () => {
    expect((await login(post("login", { password: "a".repeat(129) }))).status).toBe(401);
    const request = post("login", { password: "a".repeat(1024) });
    request.headers.set("content-length", "1");
    expect((await login(request)).status).toBe(413);
  });

  it("rejects anonymous, expired, studio and main account cookies before any data request", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const studio = createStudioSessionValue();
    for (const cookie of [
      "", sessionCookie(createAuditSessionValue(Date.now() - 31 * day)),
      `${studioSessionCookieName}=${studio}`, `${auditSessionCookieName}=${studio}`,
      "better-auth.session_token=main-account-session-fixture",
    ]) {
      for (const response of [await hot(getHot("", cookie)), await messages(post("messages", {}, { cookie }))]) {
        expect(response.status).toBe(401);
        expect(response.headers.get("cache-control")).toBe("private, no-store");
      }
    }
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("Danmu audit history", () => {
  it("uses the fixed room, literal and us parameters, full UID, safe encoding and projected fields", async () => {
    const result = vi.fn().mockResolvedValueOnce(Response.json(Array.from({ length: 51 }, (_, index) => row(index))))
      .mockResolvedValueOnce(Response.json([row(50)]));
    vi.stubGlobal("fetch", result);
    const filters = { uid, keyword: "100%_\\ &+中文" };
    const first = await queryAuditHistory(filters, now);
    expect(first.status).toBe(200);
    expect(first.headers.get("cache-control")).toBe("private, no-store");
    const [url, options] = result.mock.calls[0];
    expect(url.origin).toBe(upstreamOrigin);
    expect(url.pathname).toBe(`/api/v1/rooms/${room}/messages`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      from: "2026-11-23T16:00:00.000Z", to: new Date(now).toISOString(),
      keyword_mode: "literal", time_precision: "us", limit: "51", sender_uid: uid, keyword: filters.keyword,
    });
    expect(url.search).toContain("100%25_%5C+%26%2B");
    expect(options).toMatchObject({
      method: "GET", redirect: "error", cache: "no-store", headers: { Authorization: `Bearer ${token}` },
    });
    const page = await first.json();
    expect(page.messages).toHaveLength(50);
    expect(page.messages[0]).toEqual({
      ingest_id: row(0).ingest_id, occurred_at: time, sender_uid: uid,
      sender_name: row(0).sender_name, content: row(0).content,
    });
    expect(page.next).toEqual({ ingest_id: row(49).ingest_id, occurred_at: time });
    const next = await queryAuditHistory({ ...filters, snapshot: page.snapshot, cursor: page.next }, now + 1000);
    expect(await next.json()).toMatchObject({ next: null, messages: [{ ingest_id: row(50).ingest_id }] });
    expect(Object.fromEntries(result.mock.calls[1][0].searchParams)).toMatchObject({
      from: "2026-11-23T16:00:00.000Z", to: new Date(now).toISOString(),
      cursor_at: time, cursor_id: row(49).ingest_id, sender_uid: uid, keyword: filters.keyword,
    });
    expect((await queryAuditHistory({ ...filters, keyword: "changed", snapshot: page.snapshot }, now)).status).toBe(400);
    expect((await queryAuditHistory({ ...filters, snapshot: page.snapshot }, now + 30 * day)).status).toBe(400);
    expect(result).toHaveBeenCalledTimes(2);
  });

  it("pins Beijing dates across midnight and binds time range and order to the snapshot", async () => {
    const fetch = vi.fn(async (_url: URL) => Response.json([], { headers: { "X-Danmu-History-Order": "asc" } }));
    vi.stubGlobal("fetch", fetch);
    const scope = { dayOffset: 0, order: "asc" };
    const beforeMidnight = Date.parse("2026-11-24T15:59:59Z");
    const first = await queryAuditHistory(scope, beforeMidnight);
    const { snapshot, olderDay, range } = await first.json();
    expect(range).toEqual({ from: "2026-11-23T16:00:00.000Z", to: "2026-11-24T15:59:59.000Z" });
    expect(olderDay).toBe("2026-11-23");
    const next = await queryAuditHistory({ ...scope, snapshot }, beforeMidnight + 2000);
    expect((await next.json()).range).toEqual(range);
    expect(fetch.mock.calls.at(-1)?.[0].searchParams.get("order")).toBe("asc");
    expect((await queryAuditHistory({ order: "desc", snapshot }, beforeMidnight)).status).toBe(400);
    expect((await queryAuditHistory({ dayOffset: 1, order: "asc", snapshot }, beforeMidnight)).status).toBe(400);
    const prior = await queryAuditHistory({ date: olderDay }, beforeMidnight + 2000);
    expect((await prior.json()).range).toEqual({ from: "2026-11-22T16:00:00.000Z", to: "2026-11-23T16:00:00.000Z" });
    const custom = await queryAuditHistory({ range, order: "asc", uid }, beforeMidnight);
    expect((await custom.json()).olderDay).toBeNull();
    expect(fetch.mock.calls.at(-1)?.[0].searchParams.get("sender_uid")).toBe(uid);
    expect((await queryAuditHistory({ range: { from: range.to, to: range.from } }, beforeMidnight)).status).toBe(400);
  });

  it("passes and binds the nickname filter, and rejects a listener that does not support it", async () => {
    const fetch = vi.fn<(url: URL) => Promise<Response>>()
      .mockResolvedValueOnce(Response.json([], { headers: { "X-Danmu-History-Name-Filter": "literal" } }))
      .mockResolvedValueOnce(Response.json([]));
    vi.stubGlobal("fetch", fetch);
    const filters = { uid, keyword: "弹幕", senderName: "  牛_%  " };
    const first = await queryAuditHistory(filters, now);
    expect(first.status).toBe(200);
    expect(fetch.mock.calls[0][0].searchParams.get("sender_name")).toBe("牛_%");
    const { snapshot } = await first.json();
    expect((await queryAuditHistory({ ...filters, snapshot, senderName: "别名" }, now)).status).toBe(400);
    expect((await queryAuditHistory({ ...filters, snapshot }, now)).status).toBe(503);
  });

  it.each([{ uid }, { keyword: "词" }, {}])("supports independent filters and empty results for %j", async (filters) => {
    const fetch = vi.fn(async () => Response.json([]));
    vi.stubGlobal("fetch", fetch);
    const response = await messages(post("messages", filters));
    expect(await response.json()).toMatchObject({ messages: [], next: null });
    const [url] = (fetch.mock.calls as unknown as [URL][])[0];
    expect(url.searchParams.get("sender_uid")).toBe("uid" in filters ? filters.uid : null);
    expect(url.searchParams.get("keyword")).toBe("keyword" in filters ? filters.keyword : null);
  });

  it("rejects a browser-specified room, URL, time range and malformed cursor", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    for (const payload of [{ room_id: room }, { url: "https://foreign.test" }, { from: "2020-01-01" }, { cursor: row(0) }]) {
      expect((await messages(post("messages", payload))).status).toBe(400);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rate limits history separately and converts a source timeout to 504", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const timeout = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(timeout.signal);
    const fetch = vi.fn(async (_url, options) => {
      if (options.signal === timeout.signal) {
        timeout.abort();
        throw new Error("private source error");
      }
      return Response.json([]);
    });
    vi.stubGlobal("fetch", fetch);
    const response = await messages(post("messages", {}));
    expect(response.status).toBe(504);
    expect(await response.text()).not.toContain("private source error");
    for (let index = 1; index < 30; index++) expect((await messages(post("messages", {}))).status).toBe(200);
    expect((await messages(post("messages", {}))).status).toBe(429);
    expect(fetch).toHaveBeenCalledTimes(30);
  });
});

describe("Danmu audit monitoring", () => {
  it("validates every parameter and preserves both lists and listener times", async () => {
    const fetch = vi.fn(async () => Response.json({ ...frequency, window: "30s", threshold: 11 }));
    vi.stubGlobal("fetch", fetch);
    for (const query of ["window=1m", "threshold=1", "threshold=1001", "threshold=2.5", "threshold=2&threshold=3", "limit=101", `room_id=${room}`]) {
      expect((await hot(getHot(query))).status).toBe(400);
    }
    const response = await hot(getHot("window=30s&threshold=11&limit=10"));
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data).toMatchObject({
      window: "30s", threshold: 11, generated_at: frequency.generated_at, window_start: frequency.window_start,
      window_end: frequency.window_end, high_frequency_users: frequency.high_frequency_users,
      high_frequency_contents: frequency.high_frequency_contents,
    });
    expect(data).not.toHaveProperty("room_id");
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url] = (fetch.mock.calls as unknown as [URL][])[0];
    expect(url.pathname).toBe("/api/v1/analytics/audit-frequency");
    expect(Object.fromEntries(url.searchParams)).toEqual({ room_id: room, window: "30s", threshold: "11", limit: "10" });
  });

  it("coalesces authorized same-key requests while keeping different settings and anonymous requests separate", async () => {
    let release: (response: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => { release = resolve; });
    const fetch = vi.fn().mockReturnValueOnce(pending).mockImplementationOnce(async () => Response.json({
      ...frequency, window: "30s", total_messages: 0, users_truncated: false,
      high_frequency_users: [], high_frequency_contents: [],
    }));
    vi.stubGlobal("fetch", fetch);
    const first = hot(getHot());
    const second = hot(getHot("threshold=5&limit=50"));
    expect((await hot(getHot("", ""))).status).toBe(401);
    const different = await hot(getHot("window=30s"));
    expect(await different.json()).toMatchObject({ total_messages: 0, high_frequency_users: [], high_frequency_contents: [] });
    expect(fetch).toHaveBeenCalledTimes(2);
    release(Response.json(frequency));
    expect(await (await first).json()).toEqual(await (await second).json());
  });

  it("passes numeric and date Retry-After through and keeps upstream errors private", async () => {
    const date = "Tue, 24 Nov 2026 09:00:05 GMT";
    const fetch = vi.fn().mockResolvedValueOnce(new Response("private", { status: 429, headers: { "Retry-After": "7" } }))
      .mockResolvedValueOnce(new Response("private", { status: 429, headers: { "Retry-After": date } }))
      .mockResolvedValueOnce(new Response("private", { status: 401 }))
      .mockResolvedValueOnce(Response.json({ ...frequency, total_messages: "invalid" }));
    vi.stubGlobal("fetch", fetch);
    for (const value of ["7", date]) {
      const response = await hot(getHot());
      expect(response.status).toBe(429);
      expect(response.headers.get("retry-after")).toBe(value);
    }
    for (let index = 0; index < 2; index++) {
      const response = await hot(getHot());
      expect(response.status).toBe(503);
      expect(await response.text()).not.toMatch(/private|fixture-listener-token/);
    }
  });

  it("rejects arbitrary HTTP origins, origin paths, userinfo, redirects and mismatched source data", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    for (const address of ["http://other:3000", "http://127.0.0.1:3000", `${upstreamOrigin}/path`, "https://test@listener.test"]) {
      vi.stubEnv("DANMU_AUDIT_API_BASE_URL", address);
      expect((await hot(getHot())).status).toBe(503);
    }
    expect(fetch).not.toHaveBeenCalled();
    vi.stubEnv("DANMU_AUDIT_API_BASE_URL", "https://listener.test");
    fetch.mockResolvedValueOnce(Response.redirect("https://foreign.test/"))
      .mockResolvedValueOnce(Response.json({ ...frequency, threshold: 11 }));
    expect((await hot(getHot())).status).toBe(503);
    expect(fetch.mock.calls[0][1].redirect).toBe("error");
    expect((await hot(getHot())).status).toBe(503);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
