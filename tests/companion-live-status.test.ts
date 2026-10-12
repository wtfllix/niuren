import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const roomId = "12345678-1234-4234-8234-123456789012";
let response: Record<string, unknown>;
let fetcher: ReturnType<typeof vi.fn>;
let fail = false;
let runtime = "listening";

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-10T04:00:00Z"));
  vi.stubEnv("DANMU_API_BASE_URL", "https://listener.example.com");
  vi.stubEnv("DANMU_API_TOKEN", "test-only");
  vi.stubEnv("DANMU_EXTERNAL_ROOM_ID", "116864");
  runtime = "listening";
  fail = false;
  response = { room_id: roomId, external_room_id: "116864", status: "live",
    observed_at: "2026-10-10T04:00:00Z", valid_until: "2026-10-10T04:02:00Z",
    live_started_at: null, source: "m.huya.com:HNF_GLOBAL_INIT" };
  fetcher = vi.fn(async (url: URL) => {
    if (url.pathname === "/api/v1/rooms") return Response.json([{
      id: roomId, external_room_id: "116864", anchor_name: "test", runtime_status: runtime,
      last_checked_at: null, last_message_at: null, metadata: { liveStatus: 2 },
    }]);
    if (fail) throw new Error("listener unavailable");
    return Response.json(response);
  });
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const statusCalls = () => fetcher.mock.calls.filter(([url]) => url.pathname.endsWith("/live-status"));

describe("companion shared listener authority", () => {
  it("discovers the UUID and single-flights 100 users for five seconds", async () => {
    const { getCompanionLiveAuthority } = await import("@/lib/companion/live-status");
    const values = await Promise.all(Array.from({ length: 100 }, () => getCompanionLiveAuthority()));
    expect(values.every((value) => value?.status === "live")).toBe(true);
    expect(statusCalls()).toHaveLength(1);
    expect(fetcher.mock.calls.filter(([url]) => url.pathname === "/api/v1/rooms")).toHaveLength(1);
    const [url, options] = statusCalls()[0];
    expect(url.pathname).toBe(`/api/v1/rooms/${roomId}/live-status`);
    expect(options.headers.Authorization).toBe("Bearer test-only");
    expect(options.cache).toBe("no-store");
    vi.setSystemTime(Date.now() + 4999);
    await getCompanionLiveAuthority();
    expect(statusCalls()).toHaveLength(1);
    vi.setSystemTime(Date.now() + 1);
    await Promise.all(Array.from({ length: 100 }, () => getCompanionLiveAuthority()));
    expect(statusCalls()).toHaveLength(2);
  });
  it("clears a failed pending promise, never returns stale LIVE, and recovers", async () => {
    const { getCompanionLiveAuthority } = await import("@/lib/companion/live-status");
    await getCompanionLiveAuthority();
    vi.setSystemTime(Date.now() + 5000);
    fail = true;
    expect(await Promise.all(Array.from({ length: 100 }, () => getCompanionLiveAuthority())))
      .toEqual(Array(100).fill(null));
    expect(statusCalls()).toHaveLength(2);
    fail = false;
    response.status = "offline";
    expect((await getCompanionLiveAuthority())?.status).toBe("offline");
    expect(statusCalls()).toHaveLength(3);
  });
  it.each(["offline", "unknown"])("uses platform %s even when runtime is listening", async (status) => {
    response.status = status;
    const { getCompanionLiveAuthority } = await import("@/lib/companion/live-status");
    expect((await getCompanionLiveAuthority())?.status).toBe(status);
  });
  it("uses platform LIVE even when collector runtime is offline", async () => {
    runtime = "offline";
    const { getCompanionLiveAuthority } = await import("@/lib/companion/live-status");
    expect((await getCompanionLiveAuthority())?.status).toBe("live");
  });
  it("accepts the new live session UUID while retaining legacy compatibility", async () => {
    response.live_session_id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const { getCompanionLiveAuthority } = await import("@/lib/companion/live-status");
    expect((await getCompanionLiveAuthority())?.liveSessionId).toBe(response.live_session_id);
  });
  it.each([
    { status: "invalid" }, { room_id: "bad" }, { live_session_id: "bad" }, { external_room_id: "another" },
    { source: "untrusted" }, { observed_at: "not-iso" }, { valid_until: null }, { extra: "field" },
    { room_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
  ])("rejects malformed or mismatched contracts: %j", async (patch) => {
    Object.assign(response, patch);
    const { getCompanionLiveAuthority } = await import("@/lib/companion/live-status");
    expect(await getCompanionLiveAuthority()).toBeNull();
  });
  it("fails closed when the configured listener room is not the V1 target", async () => {
    vi.stubEnv("DANMU_EXTERNAL_ROOM_ID", "another");
    const { getCompanionLiveAuthority } = await import("@/lib/companion/live-status");
    expect(await getCompanionLiveAuthority()).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
});
