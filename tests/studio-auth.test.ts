import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  createStudioSessionValue,
  hasStudioSession,
  studioPasswordMatches,
  studioSessionCookieName,
} from "@/lib/danmu/studio-auth";

const password = "test-studio-password";
const secret = "studio-test-session-secret-at-least-32-characters";

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://niu123.net");
  vi.stubEnv("DANMU_STUDIO_PASSWORD", password);
  vi.stubEnv("DANMU_STUDIO_SESSION_SECRET", secret);
  globalThis.niurenStudioLoginLimits?.clear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("Studio password session", () => {
  it("compares the server-side password and accepts only a signed unexpired cookie", () => {
    const now = Date.parse("2026-09-22T12:00:00.000Z");
    const value = createStudioSessionValue(now);
    const headers = new Headers({ cookie: `${studioSessionCookieName}=${value}` });

    expect(studioPasswordMatches(password)).toBe(true);
    expect(studioPasswordMatches("wrong-password")).toBe(false);
    expect(hasStudioSession(headers, now + 1_000)).toBe(true);
    expect(hasStudioSession(new Headers({ cookie: `${studioSessionCookieName}=${value}x` }), now + 1_000)).toBe(false);
    expect(hasStudioSession(headers, now + 31 * 24 * 60 * 60 * 1_000)).toBe(false);
  });

  it("invalidates existing sessions when the configured password changes", () => {
    const now = Date.parse("2026-09-22T12:00:00.000Z");
    const value = createStudioSessionValue(now);
    vi.stubEnv("DANMU_STUDIO_PASSWORD", "changed-password");
    expect(hasStudioSession(new Headers({ cookie: `${studioSessionCookieName}=${value}` }), now + 1_000)).toBe(false);
  });
});

describe("Studio login route", () => {
  function loginRequest(candidate: string, ip = "198.51.100.8") {
    return new NextRequest("https://niu123.net/api/v1/danmu/studio/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "https://niu123.net",
        "X-Real-IP": ip,
      },
      body: new URLSearchParams({ password: candidate }),
    });
  }

  it("sets a secure HttpOnly cookie and redirects after a correct password", async () => {
    const { POST } = await import("@/app/api/v1/danmu/studio/login/route");
    const response = await POST(loginRequest(password));

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://niu123.net/danmu/studio");
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`${studioSessionCookieName}=`);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=lax");
    expect(cookie).not.toContain(password);
  });

  it("uses the configured public origin when the reverse proxy forwards an internal host", async () => {
    const { POST } = await import("@/app/api/v1/danmu/studio/login/route");
    const request = new NextRequest("https://0.0.0.0:3000/api/v1/danmu/studio/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "https://niu123.net",
        "X-Real-IP": "198.51.100.11",
      },
      body: new URLSearchParams({ password }),
    });
    const response = await POST(request);

    expect(response.headers.get("location")).toBe("https://niu123.net/danmu/studio");
  });

  it("rejects a wrong password without creating a session", async () => {
    const { POST } = await import("@/app/api/v1/danmu/studio/login/route");
    const response = await POST(loginRequest("wrong"));

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://niu123.net/danmu/studio/login?error=invalid");
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("returns a JSON error for the same-origin fetch login flow", async () => {
    const { POST } = await import("@/app/api/v1/danmu/studio/login/route");
    const request = loginRequest("wrong");
    request.headers.set("Accept", "application/json");
    const response = await POST(request);

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "invalid" });
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("returns JSON success and keeps the session cookie for the fetch login flow", async () => {
    const { POST } = await import("@/app/api/v1/danmu/studio/login/route");
    const request = loginRequest(password);
    request.headers.set("Accept", "application/json");
    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("set-cookie")).toContain(`${studioSessionCookieName}=`);
  });

  it("rejects cross-origin password submissions", async () => {
    const { POST } = await import("@/app/api/v1/danmu/studio/login/route");
    const request = loginRequest(password);
    request.headers.set("Origin", "https://attacker.example");
    const response = await POST(request);

    expect(response.status).toBe(403);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("rate limits repeated attempts by proxy-provided client IP", async () => {
    const { POST } = await import("@/app/api/v1/danmu/studio/login/route");
    for (let attempt = 0; attempt < 8; attempt += 1) {
      expect((await POST(loginRequest("wrong", "203.0.113.9"))).status).toBe(303);
    }
    const response = await POST(loginRequest(password, "203.0.113.9"));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://niu123.net/danmu/studio/login?error=rate");
    expect(response.headers.get("retry-after")).toBe("900");
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});
