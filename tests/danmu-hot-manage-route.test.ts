import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ identity: vi.fn(), origin: vi.fn(), enabled: vi.fn(), daily: vi.fn(), session: vi.fn(), save: vi.fn(), list: vi.fn(), window: vi.fn(), saveWindow: vi.fn() }));
vi.mock("@/lib/comment-admin", () => ({ getCommentAdminIdentity: mocks.identity }));
vi.mock("@/lib/rating-security", () => ({ validRatingOrigin: mocks.origin }));
vi.mock("@/lib/danmu/client", () => ({ DanmuApiError: class extends Error {}, getDanmuTopMessagesForDate: mocks.daily, getDanmuSessionTopMessages: mocks.session, getDanmuWindowTopMessages: mocks.window }));
vi.mock("@/lib/danmu-hot-server", () => ({
  DanmuHotItemNotFoundError: class extends Error {}, DanmuHotMergeError: class extends Error {},
  danmuHotEnabled: mocks.enabled, getAdminDanmuHotItems: mocks.list,
  importDanmuDailyTopMessages: mocks.save, importDanmuSessionTopMessages: vi.fn(),
  importDanmuWindowTopMessages: mocks.saveWindow,
  mergeDanmuHotItems: vi.fn(), reviewDanmuHotItem: vi.fn(),
}));
import { GET, POST } from "@/app/api/manage/danmu-hot/route";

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
});
const request = (date: string, method = "GET") => new NextRequest(`https://example.com/api/manage/danmu-hot?date=${date}`, { method });

describe("dated curation", () => {
  it("returns a bounded daily scan plan and imports windows individually", async () => {
    const response = await POST(request("2026-09-02&source=windows", "POST"));
    const body = await response.json();
    expect(body.windows).toHaveLength(144);
    expect(mocks.window).not.toHaveBeenCalled();
    expect((await POST(request("2026-09-02&source=windows&window=1", "POST"))).status).toBe(200);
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
    expect((await POST(request("2026-09-02", "POST"))).status).toBe(503);
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
