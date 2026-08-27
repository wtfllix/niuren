import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const noteServer = vi.hoisted(() => ({
  enabled: vi.fn(),
  setLike: vi.fn(),
}));

const security = vi.hoisted(() => ({
  allow: vi.fn(),
  validOrigin: vi.fn(),
}));

vi.mock("@/lib/niuren-note-server", () => {
  class NiurenNoteNotFoundError extends Error {}
  return {
    niurenNotesEnabled: noteServer.enabled,
    NiurenNoteNotFoundError,
    setNiurenNoteLike: noteServer.setLike,
  };
});

vi.mock("@/lib/rating-device", () => ({
  ratingDevice: () => ({
    deviceHash: "d".repeat(64),
    cookieValue: "test-cookie",
    shouldSetCookie: false,
  }),
  attachRatingCookie: (response: Response) => response,
}));

vi.mock("@/lib/rating-security", () => ({
  allowRatingWrite: security.allow,
  ratingRequestIp: () => "198.51.100.8",
  validRatingOrigin: security.validOrigin,
}));

import { PUT } from "@/app/api/v1/notes/[id]/like/route";

function likeRequest(body: string, headers: Record<string, string> = {}) {
  return new NextRequest("https://niu123.net/api/v1/notes/42/like", {
    method: "PUT",
    headers: {
      "content-type": "application/json",
      origin: "https://niu123.net",
      ...headers,
    },
    body,
  });
}

function put(request: NextRequest, id = "42") {
  return PUT(request, { params: Promise.resolve({ id }) });
}

describe("便利贴点赞接口", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    noteServer.enabled.mockReturnValue(true);
    noteServer.setLike.mockResolvedValue({ likeCount: 1, liked: true });
    security.allow.mockReturnValue(true);
    security.validOrigin.mockReturnValue(true);
  });

  it("写入明确的点赞状态并返回服务端计数", async () => {
    const response = await put(likeRequest(JSON.stringify({ liked: true })));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ enabled: true, likeCount: 1, liked: true });
    expect(noteServer.setLike).toHaveBeenCalledWith("42", "d".repeat(64), true);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("拒绝非法来源和含额外字段的请求", async () => {
    security.validOrigin.mockReturnValue(false);
    const invalidOrigin = await put(likeRequest(JSON.stringify({ liked: true })));
    expect(invalidOrigin.status).toBe(403);

    security.validOrigin.mockReturnValue(true);
    const extraField = await put(likeRequest(JSON.stringify({ liked: true, count: 99 })));
    expect(extraField.status).toBe(400);
    expect(noteServer.setLike).not.toHaveBeenCalled();
  });

  it("拒绝非数字便利贴 ID 和无效 JSON", async () => {
    expect((await put(likeRequest("{}"), "local-1")).status).toBe(404);
    expect((await put(likeRequest("{"))).status).toBe(400);
  });

  it("未知服务端错误返回 503 并留下日志", async () => {
    const error = new Error("database failed");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    noteServer.setLike.mockRejectedValue(error);

    const response = await put(likeRequest(JSON.stringify({ liked: true })));

    expect(response.status).toBe(503);
    expect(consoleError).toHaveBeenCalledWith("[niuren-note-like] Unexpected failure.", error);
    consoleError.mockRestore();
  });
});
