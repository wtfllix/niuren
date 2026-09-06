import { afterEach, expect, it, vi } from "vitest";
import { danmuDayWindows } from "@/lib/danmu/range";
import { getDanmuWindowTopMessages } from "@/lib/danmu/client";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
it("uses fixed non-overlapping Shanghai windows, never the unfinished current window", () => {
  const windows = danmuDayWindows("2026-09-02", new Date("2026-09-02T00:25:00+08:00"));
  expect(windows).toEqual([
    { index: 0, from: "2026-09-01T16:00:00.000Z", to: "2026-09-01T16:10:00.000Z" },
    { index: 1, from: "2026-09-01T16:10:00.000Z", to: "2026-09-01T16:20:00.000Z" },
  ]);
  expect(danmuDayWindows("2026-09-01", new Date("2026-09-02T00:25:00+08:00"))).toHaveLength(144);
  expect(danmuDayWindows("2026-09-02", new Date("2026-09-02T00:00:00+08:00"))).toEqual([]);
});

it.each(["valid", "wrong-time", "incomplete"])("checks historical window responses: %s", async (mode) => {
  vi.stubEnv("DANMU_API_BASE_URL", "https://listener.example.com");
  vi.stubEnv("DANMU_API_TOKEN", "test-only");
  vi.stubEnv("DANMU_EXTERNAL_ROOM_ID", `windows-${mode}`);
  const roomId = "12345678-1234-4234-8234-123456789012";
  const fetcher = vi.fn(async (url: URL) => new Response(JSON.stringify(url.pathname === "/api/v1/rooms" ? [{ id: roomId, external_room_id: `windows-${mode}`, anchor_name: "test", runtime_status: "offline", last_checked_at: null, last_message_at: null }] : {
    room_id: roomId, as_of: "2026-09-01T16:20:00Z", generated_at: "2026-09-02T00:00:00Z",
    windows: [{ window: "10m", from: mode === "wrong-time" ? "2026-09-01T16:00:00Z" : "2026-09-01T16:10:00Z", to: "2026-09-01T16:20:00Z", total_messages: "23", data_complete: mode === "incomplete" ? false : null, items: [{ rank: "1", content: "short burst", message_count: "23", share: 1 }] }],
  }), { status: 200 }));
  vi.stubGlobal("fetch", fetcher);
  if (mode === "valid") {
    expect((await getDanmuWindowTopMessages("2026-09-02", 1)).items[0].messageCount).toBe(23);
  } else await expect(getDanmuWindowTopMessages("2026-09-02", 1)).rejects.toThrow();
  expect(fetcher.mock.calls.at(-1)![0].searchParams.get("at")).toBe("2026-09-01T16:20:00.000Z");
  expect(fetcher.mock.calls.at(-1)![0].searchParams.get("limit")).toBe("50");
});
