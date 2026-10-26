import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { jwtVerify } from "jose";
import type { AccountSession } from "@/lib/account-server";
import { authorizedCommunityBackend, communityConfig, communityTicket, validCommunityState } from "@/lib/community-sso";

const mocks = vi.hoisted(() => ({ session: vi.fn(), query: vi.fn() }));
vi.mock("@/lib/account-server", () => ({ accountSession: mocks.session }));
vi.mock("@/lib/database", () => ({ getDatabasePool: () => ({ query: mocks.query }) }));
import { GET as authorize } from "@/app/api/community/authorize/route";
import { POST as introspect } from "@/app/api/community/session/route";
import { GET as status } from "@/app/api/community/status/route";

const secret = "community-test-secret-with-at-least-32-characters";
const state = "a".repeat(64);
const session = { user: { id: "immutable-user-id", name: "牛棚居民" }, session: { id: "main-session-id" } } as AccountSession;
beforeEach(() => {
  vi.stubEnv("COMMUNITY_URL", "https://community.niu123.net");
  vi.stubEnv("BETTER_AUTH_URL", "https://niu123.net");
  vi.stubEnv("COMMUNITY_SSO_SECRET", secret);
  vi.stubEnv("AUTH_ENABLED", "true");
  mocks.session.mockResolvedValue(session);
  mocks.query.mockResolvedValue({ rowCount: 1, rows: [{ expiresAt: new Date("2030-01-01") }] });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("community SSO", () => {
  it("keeps the navigation hidden until the remote deployment is verified", async () => {
    const fetch = vi.fn().mockResolvedValueOnce({ status: 503 }).mockResolvedValueOnce({ status: 204 });
    vi.stubGlobal("fetch", fetch);
    expect(await (await status()).json()).toEqual({ enabled: false });
    expect(await (await status()).json()).toEqual({ enabled: true });
    expect(fetch.mock.calls[0][0]).toBe("https://community.niu123.net/api/niuren/ready");
  });
  it("disables entry until dedicated configuration is complete", async () => {
    vi.stubEnv("COMMUNITY_SSO_SECRET", "");
    expect(communityConfig()).toBeNull();
    expect((await authorize(new Request(`https://niu123.net/api/community/authorize?state=${state}`))).status).toBe(503);
    expect(await (await status()).json()).toEqual({ enabled: false });
  });
  it.each(["https://user:password@community.niu123.net", "https://community.niu123.net/path", "https://community.niu123.net?next=evil", "https://niu123.net"])("rejects unsafe origin %s", (value) => {
    vi.stubEnv("COMMUNITY_URL", value);
    expect(() => communityConfig()).toThrow();
  });
  it("rejects plaintext production origins", () => {
    vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("COMMUNITY_URL", "http://localhost:3080");
    expect(() => communityConfig()).toThrow();
  });
  it("validates state and backend credentials", () => {
    for (const invalid of [null, "", "a".repeat(63), "x".repeat(64), [state]]) expect(validCommunityState(invalid)).toBe(false);
    expect(validCommunityState(state)).toBe(true);
    expect(authorizedCommunityBackend(`Bearer ${secret}`, secret)).toBe(true);
    expect(authorizedCommunityBackend(`Bearer ${secret}x`, secret)).toBe(false);
    expect(authorizedCommunityBackend(null, secret)).toBe(false);
  });
  it("issues a short-lived ticket bound to community, state and immutable identity", async () => {
    const config = communityConfig()!;
    const token = await communityTicket(session, state, config);
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), { issuer: config.issuer, audience: config.origin, algorithms: ["HS256"] });
    expect(payload).toMatchObject({ sub: session.user.id, sid: session.session.id, state });
    expect(payload.exp! - payload.iat!).toBe(60);
    expect(payload.jti).toBeTruthy();
    expect(payload).not.toHaveProperty("email");
    await expect(jwtVerify(token, new TextEncoder().encode(secret), { audience: "https://evil.example" })).rejects.toThrow();
    await expect(jwtVerify(token, new TextEncoder().encode(secret), { currentDate: new Date(Date.now() + 61000) })).rejects.toThrow();
  });
  it("uses a fixed callback even when an attacker supplies a redirect", async () => {
    const response = await authorize(new Request(`https://niu123.net/api/community/authorize?state=${state}&redirect_uri=https://evil.example`));
    expect(response.status).toBe(303);
    const location = new URL(response.headers.get("location")!);
    expect(location.origin + location.pathname).toBe("https://community.niu123.net/api/niuren/callback");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await authorize(new Request("https://niu123.net/api/community/authorize?state=bad"))).status).toBe(400);
  });
  it("returns logged-out users to the main-site login", async () => {
    mocks.session.mockResolvedValue(null);
    const response = await authorize(new Request(`https://niu123.net/api/community/authorize?state=${state}`));
    expect(response.headers.get("location")).toBe("https://niu123.net/community");
  });
  const request = (authorization = `Bearer ${secret}`, body: unknown = { userId: session.user.id, sessionId: session.session.id }) => new Request("https://niu123.net/api/community/session", { method: "POST", headers: { authorization, "content-type": "application/json" }, body: JSON.stringify(body) });
  it("only lets the backend introspect sessions", async () => {
    expect((await introspect(request("Bearer bad"))).status).toBe(401);
    expect(mocks.query).not.toHaveBeenCalled();
    expect((await introspect(request(undefined, { userId: [] }))).status).toBe(400);
    const response = await introspect(request());
    expect(await response.json()).toEqual({ active: true, expiresAt: "2030-01-01T00:00:00.000Z" });
    expect(mocks.query.mock.calls[0][0]).toContain('NOT account.banned');
    expect(mocks.query.mock.calls[0][1]).toEqual([session.session.id, session.user.id]);
  });
  it("fails closed for revoked, deleted or banned main accounts", async () => {
    mocks.query.mockResolvedValue({ rowCount: 0, rows: [] });
    expect(await (await introspect(request())).json()).toEqual({ active: false });
    vi.stubEnv("AUTH_ENABLED", "false");
    expect((await introspect(request())).status).toBe(503);
  });
});
