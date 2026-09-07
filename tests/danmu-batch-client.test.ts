import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { danmuDayWindows } from "@/lib/danmu/range";

const roomId = "12345678-1234-4234-8234-123456789012";
const date = "2026-09-06";
function fixture() {
  return {
    room_id: roomId, date, timezone: "Asia/Shanghai", window: "10m", as_of: "2026-09-07T00:00:00Z", generated_at: "2026-09-07T00:00:00Z",
    windows: danmuDayWindows(date, new Date("2026-09-07T00:00:00Z")).map(({ from, to }) => ({
      from, to, total_messages: "20" as string | null, data_complete: null as boolean | null, status: "data_available",
      items: [{ rank: "1", content: "meaningful batch message", message_count: "20", share: 1 }],
    })),
  };
}
let body: ReturnType<typeof fixture>;
let fetcher: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-07T00:00:00Z"));
  vi.stubEnv("DANMU_API_BASE_URL", "https://listener.example.com");
  vi.stubEnv("DANMU_API_TOKEN", "test-only");
  vi.stubEnv("DANMU_EXTERNAL_ROOM_ID", "batch-test");
  body = fixture();
  fetcher = vi.fn(async (url: URL) => new Response(JSON.stringify(url.pathname === "/api/v1/rooms"
    ? [{ id: roomId, external_room_id: "batch-test", anchor_name: "test", runtime_status: "offline", last_checked_at: null, last_message_at: null }]
    : body), { status: 200 }));
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("fetches and validates 144 windows in one upstream batch request", async () => {
  const { getDanmuDayWindowTopMessages } = await import("@/lib/danmu/client");
  const result = await getDanmuDayWindowTopMessages(date);
  expect(result.windows).toHaveLength(144);
  expect(result.windows[0]).toMatchObject({ index: 0, skipped: false, items: [{ content: "meaningful batch message", messageCount: 20 }] });
  expect(fetcher).toHaveBeenCalledTimes(2);
  const url = fetcher.mock.calls[1][0] as URL;
  expect(url.pathname).toBe("/api/v1/analytics/window-top-messages");
  expect(Object.fromEntries(url.searchParams)).toEqual({ room_id: roomId, date, timezone: "Asia/Shanghai", window: "10m", limit: "50" });
});

it("distinguishes valid empty windows from gaps and unavailable archives", async () => {
  Object.assign(body.windows[0], { status: "no_messages_observed", total_messages: "0", items: [] });
  Object.assign(body.windows[1], { status: "collection_gap", data_complete: false });
  Object.assign(body.windows[2], { status: "raw_data_unavailable", data_complete: false, total_messages: null, items: [] });
  const { getDanmuDayWindowTopMessages } = await import("@/lib/danmu/client");
  const result = await getDanmuDayWindowTopMessages(date);
  expect(result.windows.slice(0, 3).map(({ skipped, items }) => ({ skipped, items }))).toEqual([
    { skipped: false, items: [] }, { skipped: true, items: [] }, { skipped: true, items: [] },
  ]);
});

it.each([
  "room", "date", "timezone", "window", "missing", "duplicate", "bounds", "future", "null-total", "unsafe", "bad-rank", "bad-count", "empty-status", "gap-status", "archive-status",
])("rejects malformed batches before any import: %s", async (mode) => {
  if (mode === "room") body.room_id = "22345678-1234-4234-8234-123456789012";
  if (mode === "date") body.date = "2026-09-05";
  if (mode === "timezone") body.timezone = "UTC";
  if (mode === "window") body.window = "5m";
  if (mode === "missing") body.windows.pop();
  if (mode === "duplicate") body.windows[1] = body.windows[0];
  if (mode === "bounds") body.windows[0].from = body.windows[0].to;
  if (mode === "future") body.as_of = "2026-09-08T00:00:00Z";
  if (mode === "null-total") body.windows[0].total_messages = null;
  if (mode === "unsafe") body.windows[0].total_messages = "999999999999999999";
  if (mode === "bad-rank") body.windows[0].items[0].rank = "2";
  if (mode === "bad-count") body.windows[0].items[0].message_count = "21";
  if (mode === "empty-status") body.windows[0].status = "no_messages_observed";
  if (mode === "gap-status") body.windows[0].status = "collection_gap";
  if (mode === "archive-status") body.windows[0].status = "raw_data_unavailable";
  const { getDanmuDayWindowTopMessages } = await import("@/lib/danmu/client");
  await expect(getDanmuDayWindowTopMessages(date)).rejects.toThrow();
});

it("validates today's buckets using upstream as_of rather than request completion time", async () => {
  body.date = "2026-09-07";
  body.as_of = "2026-09-06T16:25:00Z";
  body.windows = danmuDayWindows(body.date, new Date(body.as_of)).map(({ from, to }) => ({ ...fixture().windows[0], from, to }));
  const { getDanmuDayWindowTopMessages } = await import("@/lib/danmu/client");
  expect((await getDanmuDayWindowTopMessages(body.date)).windows).toHaveLength(2);
  body.windows.push({ ...body.windows[1] });
  await expect(getDanmuDayWindowTopMessages(body.date)).rejects.toThrow();
});

it("propagates batch rate limiting and retry-after without falling back", async () => {
  const original = fetcher.getMockImplementation() as (url: URL) => Promise<Response>;
  fetcher.mockImplementation((url: URL) => url.pathname === "/api/v1/rooms" ? original(url)
    : Promise.resolve(new Response("limited", { status: 429, headers: { "Retry-After": "42" } })));
  const { getDanmuDayWindowTopMessages } = await import("@/lib/danmu/client");
  await expect(getDanmuDayWindowTopMessages(date)).rejects.toMatchObject({ code: "RATE_LIMITED", status: 429, retryAfter: "42" });
  expect(fetcher).toHaveBeenCalledTimes(2);
});
