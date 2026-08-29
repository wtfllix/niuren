import { describe, expect, it } from "vitest";
import { COMMENT_MAX_LENGTH, MODERATION_BATCH_MAX_ITEMS } from "@/lib/comment-types";
import { createDanmakuFeedItems, formatCommentForDanmaku, mergeDanmakuMessages } from "@/lib/comment-feed";
import {
  commentReviewSchema,
  commentSubmissionSchema,
  moderationBatchReviewSchema,
  moderationReviewSchema,
} from "@/lib/comment-validation";

describe("嘉宾留言校验", () => {
  it("整理首尾和连续空白", () => {
    expect(commentSubmissionSchema.parse({ content: "  苏神   真夯  " })).toEqual({
      content: "苏神 真夯",
    });
  });

  it("拒绝过短、过长和带网址的留言", () => {
    expect(commentSubmissionSchema.safeParse({ content: "牛" }).success).toBe(false);
    expect(commentSubmissionSchema.safeParse({ content: "牛".repeat(COMMENT_MAX_LENGTH + 1) }).success).toBe(false);
    expect(commentSubmissionSchema.safeParse({ content: "来看 https://example.com" }).success).toBe(false);
  });

  it("审核接口只接受数字 ID 和最终状态", () => {
    expect(commentReviewSchema.safeParse({ id: "12", status: "approved" }).success).toBe(true);
    expect(commentReviewSchema.safeParse({ id: "12 OR 1=1", status: "approved" }).success).toBe(false);
    expect(commentReviewSchema.safeParse({ id: "12", status: "pending" }).success).toBe(false);
    expect(moderationReviewSchema.safeParse({ id: "12", source: "note", status: "approved" }).success).toBe(true);
    expect(moderationReviewSchema.safeParse({ id: "12", source: "event", status: "approved" }).success).toBe(true);
    expect(moderationReviewSchema.safeParse({ id: "12", source: "unknown", status: "approved" }).success).toBe(false);
  });

  it("批量审核接受不同来源并拒绝重复、空列表和超量请求", () => {
    expect(moderationBatchReviewSchema.safeParse({
      items: [
        { id: "12", source: "person" },
        { id: "12", source: "note" },
      ],
      status: "approved",
    }).success).toBe(true);
    expect(moderationBatchReviewSchema.safeParse({
      items: [
        { id: "12", source: "note" },
        { id: "12", source: "note" },
      ],
      status: "rejected",
    }).success).toBe(false);
    expect(moderationBatchReviewSchema.safeParse({ items: [], status: "approved" }).success).toBe(false);
    expect(moderationBatchReviewSchema.safeParse({
      items: Array.from({ length: MODERATION_BATCH_MAX_ITEMS + 1 }, (_, index) => ({
        id: String(index + 1),
        source: "note",
      })),
      status: "approved",
    }).success).toBe(false);
  });

  it("把已审核留言标注嘉宾后放到首页弹幕前面", () => {
    const comment = {
      id: "3",
      personId: "person-3",
      personName: "冷水鱼",
      personSlug: "guest-c",
      content: "太神了",
      createdAt: "2026-08-23T00:00:00.000Z",
    };
    expect(formatCommentForDanmaku(comment)).toBe("给冷水鱼：太神了");
    expect(mergeDanmakuMessages(["原有弹幕"], [comment])).toEqual([
      "给冷水鱼：太神了",
      "原有弹幕",
    ]);
    expect(createDanmakuFeedItems(["原有弹幕"], [comment])).toEqual([
      {
        id: "comment-3",
        kind: "comment",
        text: "给冷水鱼：太神了",
        personName: "冷水鱼",
        personSlug: "guest-c",
      },
      { id: "static-0", kind: "static", text: "原有弹幕" },
    ]);
  });
});
