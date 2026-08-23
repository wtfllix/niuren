import { describe, expect, it } from "vitest";
import { NIUREN_NOTE_MAX_LENGTH } from "@/lib/niuren-note-types";
import { initialNiurenNotes } from "@/lib/niuren-note-initial";
import { niurenNoteSubmissionSchema, normalizeNiurenNote } from "@/lib/niuren-note-validation";

describe("写给牛人的便利贴校验", () => {
  it("保留十条完整的初始便利贴", () => {
    expect(initialNiurenNotes).toHaveLength(10);
    expect(initialNiurenNotes.every((note) => note.nickname && note.content && note.createdAt)).toBe(true);
  });

  it("保留合理换行并整理多余空白", () => {
    expect(normalizeNiurenNote("  牛人   加油！\r\n\r\n\r\n  天天开心  ")).toBe(
      "牛人 加油！\n\n天天开心",
    );
  });

  it("接受一段正常文字", () => {
    expect(niurenNoteSubmissionSchema.parse({ nickname: "  小牛崽 007  ", content: "牛人，直播顺利，注意休息！" })).toEqual({
      nickname: "小牛崽 007",
      content: "牛人，直播顺利，注意休息！",
    });
  });

  it("允许不同便利贴使用相同昵称", () => {
    expect(niurenNoteSubmissionSchema.safeParse({ nickname: "同一个昵称", content: "第一句话" }).success).toBe(true);
    expect(niurenNoteSubmissionSchema.safeParse({ nickname: "同一个昵称", content: "第二句话" }).success).toBe(true);
  });

  it("拒绝空昵称、过短、过长、网址和额外字段", () => {
    expect(niurenNoteSubmissionSchema.safeParse({ nickname: "", content: "牛人加油" }).success).toBe(false);
    expect(niurenNoteSubmissionSchema.safeParse({ nickname: "小牛崽", content: "牛" }).success).toBe(false);
    expect(niurenNoteSubmissionSchema.safeParse({ nickname: "小牛崽", content: "牛".repeat(NIUREN_NOTE_MAX_LENGTH + 1) }).success).toBe(false);
    expect(niurenNoteSubmissionSchema.safeParse({ nickname: "小牛崽", content: "看看 https://example.com" }).success).toBe(false);
    expect(niurenNoteSubmissionSchema.safeParse({ nickname: "小牛崽", content: "牛人加油", admin: true }).success).toBe(false);
  });
});
