import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const hot = vi.hoisted(() => ({ enabled: vi.fn(), react: vi.fn() }));
const security = vi.hoisted(() => ({ allow: vi.fn(), origin: vi.fn() }));
vi.mock("@/lib/danmu-hot-server", () => {
  class DanmuHotItemNotFoundError extends Error {}
  return { DanmuHotItemNotFoundError, danmuHotEnabled: hot.enabled, setDanmuHotReaction: hot.react };
});
vi.mock("@/lib/rating-device", () => ({
  ratingDevice: () => ({ deviceHash: "d".repeat(64), cookieValue: "cookie", shouldSetCookie: false }),
  attachRatingCookie: (response: Response) => response,
}));
vi.mock("@/lib/rating-security", () => ({
  allowRatingWrite: security.allow,
  ratingRequestIp: () => "198.51.100.8",
  validRatingOrigin: security.origin,
}));

import { PUT } from "@/app/api/v1/danmu/hot/[id]/reaction/route";
const id = "a".repeat(64);

describe("弹幕热榜互动接口", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hot.enabled.mockReturnValue(true);
    hot.react.mockResolvedValue({ reaction: "like", active: true, count: 1 });
    security.allow.mockReturnValue(true);
    security.origin.mockReturnValue(true);
  });

  it("写入明确的点赞状态", async () => {
    const request = new NextRequest(`https://niu123.net/api/v1/danmu/hot/${id}/reaction`, {
      method: "PUT", headers: { origin: "https://niu123.net", "content-type": "application/json" },
      body: JSON.stringify({ reaction: "like", active: true }),
    });
    const response = await PUT(request, { params: Promise.resolve({ id }) });
    expect(response.status).toBe(200);
    expect(hot.react).toHaveBeenCalledWith(id, "d".repeat(64), "like", true);
    expect(await response.json()).toMatchObject({ enabled: true, count: 1 });
  });

  it("拒绝额外字段和非法来源", async () => {
    const invalidBody = new NextRequest(`https://niu123.net/api/v1/danmu/hot/${id}/reaction`, {
      method: "PUT", headers: { origin: "https://niu123.net", "content-type": "application/json" },
      body: JSON.stringify({ reaction: "favorite", active: true, count: 99 }),
    });
    expect((await PUT(invalidBody, { params: Promise.resolve({ id }) })).status).toBe(400);
    security.origin.mockReturnValue(false);
    const invalidOrigin = new NextRequest(`https://niu123.net/api/v1/danmu/hot/${id}/reaction`, {
      method: "PUT", headers: { origin: "https://evil.example", "content-type": "application/json" }, body: "{}",
    });
    expect((await PUT(invalidOrigin, { params: Promise.resolve({ id }) })).status).toBe(403);
  });
});
