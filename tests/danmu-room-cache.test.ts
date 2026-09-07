import { afterEach, beforeEach, expect, it, vi } from "vitest";

const roomId = "12345678-1234-4234-8234-123456789012";
let status = "offline";
let fetcher: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-07T00:00:00Z"));
  vi.stubEnv("DANMU_API_BASE_URL", "https://listener.example.com");
  vi.stubEnv("DANMU_API_TOKEN", "test-only");
  vi.stubEnv("DANMU_EXTERNAL_ROOM_ID", "cache-test");
  status = "offline";
  fetcher = vi.fn(async (url: URL) => new Response(JSON.stringify(url.pathname === "/api/v1/rooms"
    ? [{ id: roomId, external_room_id: "cache-test", anchor_name: "test", runtime_status: status, last_checked_at: null, last_message_at: null }]
    : {
      room_id: roomId, as_of: url.searchParams.get("at"), generated_at: "2026-09-07T00:00:00Z",
      windows: [{ window: "10m", from: new Date(new Date(url.searchParams.get("at")!).getTime() - 600_000).toISOString(), to: url.searchParams.get("at"), total_messages: "0", data_complete: true, items: [] }],
    }), { status: 200 }));
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const roomCalls = () => fetcher.mock.calls.filter(([url]) => url.pathname === "/api/v1/rooms");

it("shares concurrent room lookups and reuses the ID throughout a historical scan", async () => {
  const { getDanmuWindowTopMessages } = await import("@/lib/danmu/client");
  await Promise.all([0, 1].map((index) => getDanmuWindowTopMessages("2026-09-06", index)));
  expect(roomCalls()).toHaveLength(1);
  vi.setSystemTime(Date.now() + 270_000);
  await getDanmuWindowTopMessages("2026-09-06", 2);
  expect(roomCalls()).toHaveLength(1);
  vi.setSystemTime(Date.now() + 31_000);
  await getDanmuWindowTopMessages("2026-09-06", 3);
  expect(roomCalls()).toHaveLength(2);
});

it("still refreshes live status after ten seconds", async () => {
  const { getDanmuWindowTopMessages, getDanmuLive } = await import("@/lib/danmu/client");
  await getDanmuWindowTopMessages("2026-09-06", 0);
  expect((await getDanmuLive()).room.liveStatus).toBe("offline");
  status = "listening";
  vi.setSystemTime(Date.now() + 11_000);
  await getDanmuWindowTopMessages("2026-09-06", 1);
  expect(roomCalls()).toHaveLength(1);
  expect((await getDanmuLive()).room.liveStatus).toBe("live");
  expect(roomCalls()).toHaveLength(2);
});

it.each(["DANMU_API_BASE_URL", "DANMU_API_TOKEN"])("isolates caches when %s changes", async (name) => {
  const { getDanmuWindowTopMessages } = await import("@/lib/danmu/client");
  await getDanmuWindowTopMessages("2026-09-06", 0);
  vi.stubEnv(name, name.endsWith("URL") ? "https://other.example.com" : "rotated-test-token");
  await getDanmuWindowTopMessages("2026-09-06", 1);
  expect(roomCalls()).toHaveLength(2);
});

it("clears failed in-flight lookups so subsequent requests can recover", async () => {
  const { getDanmuWindowTopMessages } = await import("@/lib/danmu/client");
  fetcher.mockResolvedValueOnce(new Response("unavailable", { status: 503 }));
  const results = await Promise.allSettled([0, 1].map((index) => getDanmuWindowTopMessages("2026-09-06", index)));
  expect(results.map((result) => result.status)).toEqual(["rejected", "rejected"]);
  expect(roomCalls()).toHaveLength(1);
  await getDanmuWindowTopMessages("2026-09-06", 2);
  expect(roomCalls()).toHaveLength(2);
});
