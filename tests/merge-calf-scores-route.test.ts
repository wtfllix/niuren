import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const harness = vi.hoisted(() => ({
  submit: vi.fn(),
  allow: vi.fn(),
  origin: vi.fn(),
  session: vi.fn(),
}));

vi.mock("@/lib/merge-calf/score-server", () => ({
  MergeCalfScoreError: class MergeCalfScoreError extends Error {
    constructor(message: string, public status = 400) { super(message); }
  },
  submitMergeCalfScore: harness.submit,
}));

vi.mock("@/lib/account-server", () => ({ accountSession: harness.session }));

vi.mock("@/lib/rating-security", () => ({
  allowRatingWrite: harness.allow,
  validRatingOrigin: harness.origin,
}));

import { POST } from "@/app/api/v1/merge-calf/scores/route";
import { scoreRun, mergesAt } from "./merge-calf-score-fixtures";
import { COMBO_STATS_BINS } from "@/lib/merge-calf/core/combo";

const account = { user: { id: "user-1" } };

function body(overrides: Record<string, unknown> = {}) {
  return scoreRun({ merges: mergesAt(3, 1), ...overrides });
}

function request(payload: unknown) {
  return new NextRequest("https://niu123.net/api/v1/merge-calf/scores", {
    method: "POST",
    headers: { "Content-Type": "application/json", origin: "https://niu123.net", "X-Merge-Calf-Account": "user-1" },
    body: JSON.stringify(payload),
  });
}

describe("合成大牛崽成绩接口", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    harness.session.mockResolvedValue(account);
    harness.allow.mockReturnValue(true);
    harness.origin.mockReturnValue(true);
    harness.submit.mockResolvedValue({ improved: true, rank: 2, total: 5, bestScore: 3, bestLevel: 3, plays: 1 });
  });

  it("未登录时拒绝提交，并提示登录后才会上榜", async () => {
    harness.session.mockResolvedValue(null);
    const response = await POST(request(body()));
    expect(response.status).toBe(401);
    expect((await response.json()).error).toContain("登录");
    expect(harness.submit).not.toHaveBeenCalled();
  });

  it("拒绝跨站来源的提交", async () => {
    harness.origin.mockReturnValue(false);
    const response = await POST(request(body()));
    expect(response.status).toBe(403);
    expect(harness.submit).not.toHaveBeenCalled();
  });

  it("切换账号后拒绝把旧成绩记到新账号", async () => {
    harness.session.mockResolvedValue({ user: { id: "user-2" } });
    const response = await POST(request(body()));
    expect(response.status).toBe(409);
    expect((await response.json()).field).toBe("account");
    expect(harness.submit).not.toHaveBeenCalled();
  });

  it("限制同一账号的提交频率", async () => {
    harness.allow.mockReturnValue(false);
    const response = await POST(request(body()));
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(harness.submit).not.toHaveBeenCalled();
  });

  it("把自洽的成绩交给服务端记录", async () => {
    const response = await POST(request(body()));
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data).toMatchObject({ enabled: true, saved: true, rank: 2, total: 5, bestScore: 3 });
    expect(harness.submit).toHaveBeenCalledWith(account, expect.objectContaining({ score: 3, highestLevel: 5 }));
  });
  it("接受固定宽度连击统计并拒绝与合成数不符的数据", async () => {
    const comboHits = Array.from({ length: COMBO_STATS_BINS }, () => 0);
    comboHits[1] = 1;
    expect((await POST(request(body({ comboHits })))).status).toBe(200);
    comboHits[1] = 2;
    const invalid = await POST(request(body({ comboHits })));
    expect(invalid.status).toBe(422);
    expect((await invalid.json()).field).toBe("comboHits");
  });

  it("拒绝与合成账本不一致的分数", async () => {
    const response = await POST(request(body({ score: 99 })));
    expect(response.status).toBe(422);
    expect((await response.json()).field).toBe("score");
    expect(harness.submit).not.toHaveBeenCalled();
  });

  it("拒绝结构不完整的成绩", async () => {
    const response = await POST(request({ score: 3 }));
    expect(response.status).toBe(400);
    expect(harness.submit).not.toHaveBeenCalled();
  });

  it("把服务端不可用转换为 503", async () => {
    const { MergeCalfScoreError } = await import("@/lib/merge-calf/score-server");
    harness.submit.mockRejectedValue(new MergeCalfScoreError("排行榜服务暂时不可用。", 503));
    const response = await POST(request(body()));
    expect(response.status).toBe(503);
  });
});
