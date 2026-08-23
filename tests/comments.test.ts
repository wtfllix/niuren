import { describe, expect, it } from "vitest";
import { COMMENT_MAX_LENGTH } from "@/lib/comment-types";
import { formatCommentForDanmaku, mergeDanmakuMessages } from "@/lib/comment-feed";
import { commentReviewSchema, commentSubmissionSchema } from "@/lib/comment-validation";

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
  });

  it("把已审核留言标注嘉宾后放到首页弹幕前面", () => {
    const comment = {
      id: "3",
      personId: "person-3",
      personName: "冷水鱼",
      content: "太神了",
      createdAt: "2026-08-23T00:00:00.000Z",
    };
    expect(formatCommentForDanmaku(comment)).toBe("给冷水鱼：太神了");
    expect(mergeDanmakuMessages(["原有弹幕"], [comment])).toEqual([
      "给冷水鱼：太神了",
      "原有弹幕",
    ]);
  });
});
