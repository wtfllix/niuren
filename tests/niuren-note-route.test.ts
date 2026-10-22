import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const noteServer = vi.hoisted(() => ({
  enabled: vi.fn(),
  getNotes: vi.fn(),
  validCursor: vi.fn(),
}));

vi.mock("@/lib/niuren-note-server", () => ({
  DuplicateNiurenNoteError: class DuplicateNiurenNoteError extends Error {},
  NiurenNoteRateLimitError: class NiurenNoteRateLimitError extends Error {},
  getNiurenNotes: noteServer.getNotes,
  niurenNotesEnabled: noteServer.enabled,
  submitNiurenNote: vi.fn(),
  validNiurenNoteCursor: noteServer.validCursor,
}));

vi.mock("@/lib/rating-device", () => ({
  ratingDevice: () => ({
    deviceHash: "d".repeat(64),
    cookieValue: "test-cookie",
    shouldSetCookie: false,
  }),
  attachRatingCookie: (response: Response) => response,
}));

vi.mock("@/lib/rating-security", () => ({
  allowRatingWrite: () => true,
  ratingRequestIp: () => "198.51.100.8",
  validRatingOrigin: () => true,
}));

import { GET } from "@/app/api/v1/notes/route";

describe("便利贴列表排序接口", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    noteServer.enabled.mockReturnValue(true);
    noteServer.validCursor.mockReturnValue(true);
    noteServer.getNotes.mockResolvedValue({
      notes: [],
      count: 0,
      nextCursor: null,
      hasMore: false,
    });
  });

  it("把点赞排序和复合游标传给列表查询", async () => {
    const cursor = "7:1787832000000:20";
    const request = new NextRequest(
      `https://niu123.net/api/v1/notes?sort=liked&cursor=${cursor}`,
    );

    const response = await GET(request);

    expect(response.status).toBe(200);
    expect(noteServer.validCursor).toHaveBeenCalledWith(cursor, "liked");
    expect(noteServer.getNotes).toHaveBeenCalledWith(cursor, "d".repeat(64), "liked");
  });

  it("把昵称搜索条件传给列表查询", async () => {
    const request = new NextRequest(
      "https://niu123.net/api/v1/notes?sort=recent&nickname=%E5%B0%8F%E7%89%9B",
    );

    const response = await GET(request);

    expect(response.status).toBe(200);
    expect(noteServer.getNotes).toHaveBeenCalledWith(undefined, "d".repeat(64), "recent", "小牛");
  });

  it("拒绝过长的昵称搜索条件", async () => {
    const nickname = encodeURIComponent("牛".repeat(17));
    const response = await GET(new NextRequest(
      `https://niu123.net/api/v1/notes?nickname=${nickname}`,
    ));

    expect(response.status).toBe(400);
    expect(noteServer.getNotes).not.toHaveBeenCalled();
  });

  it("直接读取目标页并传递时间升序和昵称过滤", async () => {
    const response = await GET(new NextRequest(
      "https://niu123.net/api/v1/notes?sort=oldest&page=12&nickname=小牛",
    ));
    expect(response.status).toBe(200);
    expect(noteServer.getNotes).toHaveBeenCalledWith(undefined, "d".repeat(64), "oldest", "小牛", 12);
  });

  it.each(["0", "-1", "1.5", "", "NaN", "9007199254740992", "2&cursor=20"])("拒绝无效页码或混用游标：%s", async (page) => {
    const response = await GET(new NextRequest(`https://niu123.net/api/v1/notes?page=${page}`));
    expect(response.status).toBe(400);
    expect(noteServer.getNotes).not.toHaveBeenCalled();
  });

  it("拒绝未知排序方式和不匹配的游标", async () => {
    const invalidSort = await GET(new NextRequest(
      "https://niu123.net/api/v1/notes?sort=popular",
    ));
    expect(invalidSort.status).toBe(400);
    expect(noteServer.getNotes).not.toHaveBeenCalled();

    noteServer.validCursor.mockReturnValue(false);
    const invalidCursor = await GET(new NextRequest(
      "https://niu123.net/api/v1/notes?sort=liked&cursor=20",
    ));
    expect(invalidCursor.status).toBe(400);
    expect(noteServer.getNotes).not.toHaveBeenCalled();
  });
});
