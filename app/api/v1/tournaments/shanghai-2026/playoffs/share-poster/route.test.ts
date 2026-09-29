import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { AccountError } from "@/lib/account-server";
import { PredictionError } from "@/lib/shanghai-prediction-server";
import { derivePosterData } from "@/lib/shanghai-playoff-poster-data";
import { posterTestPicks, posterTestSeeds, posterTestTeams } from "@/lib/shanghai-playoff-poster-test-fixtures";

const mocks = vi.hoisted(() => ({
  requireAccount: vi.fn(),
  getPrediction: vi.fn(),
}));

vi.mock("@/lib/account-server", () => ({
  AccountError: class AccountError extends Error { constructor(message: string, public status = 400) { super(message); } },
  requireAccount: mocks.requireAccount,
}));
vi.mock("@/lib/shanghai-playoff-server", () => ({ getMyPlayoffPosterPrediction: mocks.getPrediction }));
vi.mock("@/lib/shanghai-prediction-server", () => ({
  PredictionError: class PredictionError extends Error { constructor(message: string, public status = 400) { super(message); } },
}));

import { GET } from "@/app/api/v1/tournaments/shanghai-2026/playoffs/share-poster/route";

describe("GET playoff share poster", () => {
  beforeEach(() => {
    mocks.requireAccount.mockReset().mockResolvedValue({ user: { id: "api-test-user" } });
    mocks.getPrediction.mockReset().mockResolvedValue({
      predictionId: "api-test-user",
      updatedAt: "2026-09-26T01:00:00.000Z",
      data: derivePosterData({ seeds: posterTestSeeds, picks: posterTestPicks, teams: posterTestTeams }),
    });
  });

  it("returns PNG bytes for the authenticated user's complete prediction", async () => {
    const response = await GET(new NextRequest("http://localhost/api/v1/tournaments/shanghai-2026/playoffs/share-poster?predictionId=me"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(Buffer.from(await response.arrayBuffer()).subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  });

  it("returns 400 for missing predictionId and 404 for unknown IDs", async () => {
    expect((await GET(new NextRequest("http://localhost/api/v1/tournaments/shanghai-2026/playoffs/share-poster"))).status).toBe(400);
    expect((await GET(new NextRequest("http://localhost/api/v1/tournaments/shanghai-2026/playoffs/share-poster?predictionId=unknown"))).status).toBe(404);
  });

  it("requires the current account before reading picks", async () => {
    mocks.requireAccount.mockRejectedValueOnce(new AccountError("请先登录。", 401));
    const response = await GET(new NextRequest("http://localhost/api/v1/tournaments/shanghai-2026/playoffs/share-poster?predictionId=me"));
    expect(response.status).toBe(401);
    expect(mocks.getPrediction).not.toHaveBeenCalled();
  });

  it("returns the existing prediction error statuses", async () => {
    mocks.getPrediction.mockRejectedValueOnce(new PredictionError("不存在", 404));
    expect((await GET(new NextRequest("http://localhost/api/v1/tournaments/shanghai-2026/playoffs/share-poster?predictionId=me"))).status).toBe(404);
    mocks.getPrediction.mockRejectedValueOnce(new PredictionError("尚未完成", 400));
    expect((await GET(new NextRequest("http://localhost/api/v1/tournaments/shanghai-2026/playoffs/share-poster?predictionId=me"))).status).toBe(400);
  });
});
