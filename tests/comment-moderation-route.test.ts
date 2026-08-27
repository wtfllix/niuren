import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const moderation = vi.hoisted(() => ({
  reviewItems: vi.fn(),
  setPinned: vi.fn(),
}));

vi.mock("@/lib/comment-admin", () => ({
  getCommentAdminIdentity: () => Promise.resolve({ email: "owner@niu123.net" }),
}));

vi.mock("@/lib/comment-server", () => ({
  commentsEnabled: () => true,
  getCommentsForReview: vi.fn(),
  reviewComment: vi.fn(),
}));

vi.mock("@/lib/niuren-note-server", () => ({
  getNiurenNotesForReview: vi.fn(),
  niurenNotesEnabled: () => true,
  reviewNiurenNote: vi.fn(),
  setNiurenNotePinned: moderation.setPinned,
}));

vi.mock("@/lib/rating-security", () => ({
  validRatingOrigin: () => true,
}));

vi.mock("@/lib/moderation-server", () => ({
  ModerationItemsNotFoundError: class ModerationItemsNotFoundError extends Error {},
  reviewModerationItems: moderation.reviewItems,
}));

import { PATCH } from "@/app/api/manage/comments/route";

function patchRequest(body: unknown) {
  return new NextRequest("https://niu123.net/api/manage/comments", {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      origin: "https://niu123.net",
    },
    body: JSON.stringify(body),
  });
}

describe("批量留言审核接口", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    moderation.reviewItems.mockResolvedValue(2);
    moderation.setPinned.mockResolvedValue({ pinnedAt: "2026-08-28T10:00:00.000Z" });
  });

  it("把不同来源的选择交给原子批量事务", async () => {
    const items = [
      { id: "11", source: "person" },
      { id: "21", source: "note" },
    ];

    const response = await PATCH(patchRequest({ items, status: "approved" }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, updated: 2 });
    expect(moderation.reviewItems).toHaveBeenCalledWith(
      items,
      "approved",
      "owner@niu123.net",
    );
  });

  it("在进入数据库前拒绝重复选择", async () => {
    const response = await PATCH(patchRequest({
      items: [
        { id: "21", source: "note" },
        { id: "21", source: "note" },
      ],
      status: "rejected",
    }));

    expect(response.status).toBe(400);
    expect(moderation.reviewItems).not.toHaveBeenCalled();
  });

  it("允许管理员置顶多张已通过便利贴", async () => {
    const response = await PATCH(patchRequest({
      action: "pin",
      id: "21",
      source: "note",
      pinned: true,
    }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      pinnedAt: "2026-08-28T10:00:00.000Z",
    });
    expect(moderation.setPinned).toHaveBeenCalledWith("21", true);
  });
});
