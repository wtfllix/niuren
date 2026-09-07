import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ identity: vi.fn(), origin: vi.fn(), enabled: vi.fn(), daily: vi.fn(), session: vi.fn(), save: vi.fn(), list: vi.fn(), window: vi.fn(), saveWindow: vi.fn(), batch: vi.fn(), saveBatch: vi.fn() }));
vi.mock("@/lib/comment-admin", () => ({ getCommentAdminIdentity: mocks.identity }));
vi.mock("@/lib/rating-security", () => ({ validRatingOrigin: mocks.origin }));
vi.mock("@/lib/danmu/client", () => ({ DanmuApiError: class extends Error {
  constructor(public code: string, message: string, public status = 503, public retryAfter?: string) { super(message); }
}, getDanmuDayWindowTopMessages: mocks.batch, getDanmuTopMessagesForDate: mocks.daily, getDanmuSessionTopMessages: mocks.session, getDanmuWindowTopMessages: mocks.window }));
vi.mock("@/lib/danmu-hot-server", () => ({
  DanmuHotItemNotFoundError: class extends Error {}, DanmuHotMergeError: class extends Error {},
  danmuHotEnabled: mocks.enabled, getAdminDanmuHotItems: mocks.list,
  importDanmuDailyTopMessages: mocks.save, importDanmuSessionTopMessages: vi.fn(),
  importDanmuWindowTopMessages: mocks.saveWindow,
  importDanmuDayWindowSnapshot: mocks.saveBatch,
  mergeDanmuHotItems: vi.fn(), reviewDanmuHotItem: vi.fn(),
}));
import { GET, POST } from "@/app/api/manage/danmu-hot/route";
import { DanmuApiError } from "@/lib/danmu/client";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.identity.mockResolvedValue({ email: "admin@example.com" });
  mocks.origin.mockReturnValue(true);
  mocks.enabled.mockReturnValue(true);
  mocks.list.mockResolvedValue([]);
  mocks.daily.mockResolvedValue({ date: "2026-09-02", items: [{ rank: 1, content: "daily", messageCount: 42 }] });
  mocks.save.mockResolvedValue({ imported: 1 });
  mocks.window.mockResolvedValue({ items: [{ content: "burst", messageCount: 23, rank: 1 }] });
  mocks.saveWindow.mockResolvedValue({ imported: 1 });
  mocks.batch.mockResolvedValue({ windows: [{ index: 0, skipped: false, items: [] }, { index: 1, skipped: true, items: [] }] });
  mocks.saveBatch.mockResolvedValue({ completed: 1, skipped: 1, total: 2, imported: 0 });
});
const request = (date: string, method = "GET") => new NextRequest(`https://example.com/api/manage/danmu-hot?date=${date}`, { method });

describe("dated curation", () => {
  it("fetches one batch and daily ranking before atomic import", async () => {
    const response = await POST(request("2026-09-02&source=windows&batch=1", "POST"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, completed: 1, skipped: 1, total: 2, imported: 0 });
    expect(mocks.batch).toHaveBeenCalledExactlyOnceWith("2026-09-02");
    expect(mocks.saveBatch).toHaveBeenCalledWith("2026-09-02", [{ rank: 1, content: "daily", messageCount: 42 }], [{ index: 0, skipped: false, items: [] }, { index: 1, skipped: true, items: [] }]);
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.window).not.toHaveBeenCalled();
    expect(response.headers.get("Server-Timing")).toContain("daily;dur=");
  });
  it("preserves retry-after and does not fall back to 144 individual queries", async () => {
    mocks.batch.mockRejectedValueOnce(new DanmuApiError("RATE_LIMITED", "rate limited", 429, "30"));
    const response = await POST(request("2026-09-02&source=windows&batch=1", "POST"));
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("30");
    expect(mocks.daily).not.toHaveBeenCalled();
    expect(mocks.saveBatch).not.toHaveBeenCalled();
    expect(mocks.window).not.toHaveBeenCalled();
  });
  it("does not write either snapshot when the daily fetch fails", async () => {
    mocks.daily.mockRejectedValueOnce(new Error("daily failed"));
    expect((await POST(request("2026-09-02&source=windows&batch=1", "POST"))).status).toBe(503);
    expect(mocks.saveBatch).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it.each(["batch=2&source=windows", "batch=1&source=daily", "batch=1&source=windows&window=1"])("rejects invalid batch options: %s", async (params) => {
    expect((await POST(request(`2026-09-02&${params}`, "POST"))).status).toBe(400);
    expect(mocks.batch).not.toHaveBeenCalled();
  });
  it("returns a bounded daily scan plan and imports windows individually", async () => {
    const response = await POST(request("2026-09-02&source=windows", "POST"));
    const body = await response.json();
    expect(body.windows).toHaveLength(144);
    expect(mocks.window).not.toHaveBeenCalled();
    const windowResponse = await POST(request("2026-09-02&source=windows&window=1", "POST"));
    expect(windowResponse.status).toBe(200);
    expect(windowResponse.headers.get("Server-Timing")).toMatch(/^auth;dur=\d+\.\d, upstream;dur=\d+\.\d, db;dur=\d+\.\d, total;dur=\d+\.\d$/);
    expect(windowResponse.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.window).toHaveBeenCalledWith("2026-09-02", 1);
    expect(mocks.saveWindow).toHaveBeenCalledWith("2026-09-02", 1, [{ content: "burst", messageCount: 23, rank: 1 }]);
  });
  it.each(["source=bad", "source=windows&window=-1", "source=windows&window=144", "window=1", "source=windows&window=1.5"])("rejects invalid window parameters %s", async (params) => {
    expect((await POST(request(`2026-09-02&${params}`, "POST"))).status).toBe(400);
    expect(mocks.saveWindow).not.toHaveBeenCalled();
  });
  it("paginates without dropping the lookahead item", async () => {
    mocks.list.mockResolvedValue(Array.from({ length: 101 }, (_, id) => ({ id })));
    const response = await GET(request("2026-09-02&source=windows&offset=200"));
    const body = await response.json();
    expect(body.items).toHaveLength(100);
    expect(body.hasMore).toBe(true);
    expect(mocks.list).toHaveBeenCalledWith("pending", "", "2026-09-02", "windows", 200);
  });
  it("queries and imports the requested day, not the latest session", async () => {
    const response = await POST(request("2026-09-02", "POST"));
    expect(response.status).toBe(200);
    expect(mocks.daily).toHaveBeenCalledWith("2026-09-02");
    expect(mocks.save).toHaveBeenCalledWith("2026-09-02", [{ rank: 1, content: "daily", messageCount: 42 }]);
    expect(mocks.session).not.toHaveBeenCalled();
  });
  it("filters the saved candidates without mutating on GET", async () => {
    expect((await GET(request("2026-09-02"))).status).toBe(200);
    expect(mocks.list).toHaveBeenCalledWith("pending", "", "2026-09-02", "daily", 0);
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it.each(["", "2026-02-30", "2999-01-01", "invalid"])("rejects invalid date %s", async (date) => {
    expect((await GET(request(date))).status).toBe(400);
    expect((await POST(request(date, "POST"))).status).toBe(400);
    expect(mocks.daily).not.toHaveBeenCalled();
  });
  it("requires admin identity and a valid origin", async () => {
    mocks.identity.mockResolvedValue(null);
    expect((await POST(request("2026-09-02", "POST"))).status).toBe(401);
    mocks.identity.mockResolvedValue({ email: "admin@example.com" });
    mocks.origin.mockReturnValue(false);
    expect((await POST(request("2026-09-02", "POST"))).status).toBe(403);
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("does not save when the upstream query fails", async () => {
    mocks.daily.mockRejectedValueOnce(new Error("unavailable"));
    const response = await POST(request("2026-09-02", "POST"));
    expect(response.status).toBe(503);
    expect(response.headers.get("Server-Timing")).toContain("upstream;dur=");
    expect(response.headers.get("Server-Timing")).not.toContain("db;dur=");
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
