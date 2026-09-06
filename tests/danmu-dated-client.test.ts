import { afterEach, expect, it, vi } from "vitest";
import { getDanmuTopMessagesForDate } from "@/lib/danmu/client";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
it("sends the selected date to upstream and retains candidates beyond the old top 50", async () => {
  vi.stubEnv("DANMU_API_BASE_URL", "https://listener.example.com");
  vi.stubEnv("DANMU_API_TOKEN", "test-only");
  vi.stubEnv("DANMU_EXTERNAL_ROOM_ID", "dated-test-room");
  const fetcher = vi.fn(async (url: URL) => new Response(JSON.stringify(url.pathname === "/api/v1/rooms" ? [{
    id: "12345678-1234-4234-8234-123456789012", external_room_id: "dated-test-room", anchor_name: "test", runtime_status: "offline", last_checked_at: null, last_message_at: null,
  }] : Array.from({ length: 100 }, (_, i) => ({ rank: String(i + 1), content: `unique daily message number ${i}`, message_count: String(1000 - i), share: 0.01 }))), { status: 200 }));
  vi.stubGlobal("fetch", fetcher);
  const result = await getDanmuTopMessagesForDate("2026-09-01");
  const url = fetcher.mock.calls.at(-1)![0];
  expect(url.pathname).toBe("/api/v1/analytics/top-messages");
  expect(url.searchParams.get("date")).toBe("2026-09-01");
  expect(url.searchParams.get("limit")).toBe("100");
  expect(result.date).toBe("2026-09-01");
  expect(result.items).toHaveLength(100);
});
it("rejects invalid dates before making any upstream request", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  await expect(getDanmuTopMessagesForDate("2026-02-30")).rejects.toMatchObject({ code: "INVALID_DATE", status: 400 });
  expect(fetcher).not.toHaveBeenCalled();
});
