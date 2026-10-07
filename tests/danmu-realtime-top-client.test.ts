import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const roomId = "12345678-1234-4234-8234-123456789012";
const requestedWindows = ["1m", "5m", "10m"] as const;

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("DANMU_API_BASE_URL", "https://listener.example.com");
  vi.stubEnv("DANMU_API_TOKEN", "test-only");
  vi.stubEnv("DANMU_EXTERNAL_ROOM_ID", "realtime-top-test");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("realtime top client", () => {
  it("requests the three supported windows in order without an at parameter", async () => {
    const fetcher = vi.fn(async (url: URL) => {
      if (url.pathname === "/api/v1/rooms") {
        return new Response(JSON.stringify([{
          id: roomId,
          external_room_id: "realtime-top-test",
          anchor_name: "test",
          runtime_status: "listening",
          last_checked_at: null,
          last_message_at: null,
        }]), { status: 200 });
      }
      const windows = (url.searchParams.get("windows") ?? "1m,5m,10m").split(",");
      if (windows.some((window) => !requestedWindows.some((supported) => supported === window))
        || new Set(windows).size !== windows.length) {
        return new Response(JSON.stringify({ error: { code: "INVALID_PARAMETER" } }), { status: 400 });
      }
      return new Response(JSON.stringify({
        room_id: roomId,
        as_of: "2026-09-22T00:00:00.000Z",
        generated_at: "2026-09-22T00:00:00.010Z",
        windows: windows.map((window, index) => ({
          window,
          from: "2026-09-21T23:59:00.000Z",
          to: "2026-09-22T00:00:00.000Z",
          total_messages: String(index + 1),
          data_complete: true,
          items: [{ rank: "1", content: `${window} content`, message_count: String(index + 1), share: 1 }],
        })),
      }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetcher);

    const { getDanmuRealtimeTopMessages } = await import("@/lib/danmu/client");
    const result = await getDanmuRealtimeTopMessages();
    const upstreamCall = fetcher.mock.calls.find(([url]) => url.pathname === "/api/v1/analytics/realtime-top-messages");

    expect(upstreamCall).toBeDefined();
    expect(upstreamCall?.[0].searchParams.get("windows")).toBe("1m,5m,10m");
    expect(upstreamCall?.[0].searchParams.get("limit")).toBe("50");
    expect(upstreamCall?.[0].searchParams.has("at")).toBe(false);
    expect(result.windows.map((window) => window.window)).toEqual(requestedWindows);
    expect(result.windows[0]?.window).toBe("1m");
    expect(result.windows[0]?.items[0]?.content).toBe("1m content");
  });
});
