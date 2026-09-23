import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DanmuRealtimeTopMessagesResponse } from "@/lib/danmu/types";

const client = vi.hoisted(() => ({
  getRealtimeTop: vi.fn<() => Promise<DanmuRealtimeTopMessagesResponse>>(),
}));

vi.mock("@/lib/danmu/client", () => ({
  DanmuApiError: class DanmuApiError extends Error {
    constructor(
      public readonly code: string,
      message: string,
      public readonly status = 503,
      public readonly retryAfter?: string,
    ) {
      super(message);
    }
  },
  getDanmuRealtimeTopMessages: client.getRealtimeTop,
}));

function realtimeTopResponse(generatedAt = "2026-09-22T00:00:00.000Z"): DanmuRealtimeTopMessagesResponse {
  const windows: DanmuRealtimeTopMessagesResponse["windows"][number]["window"][] = ["15s", "1m", "5m", "10m"];
  return {
    asOf: generatedAt,
    generatedAt,
    windows: windows.map((window) => ({
      window,
      from: "2026-09-21T23:59:00.000Z",
      to: "2026-09-22T00:00:00.000Z",
      totalMessages: 1,
      dataComplete: true,
      items: [{ rank: 1, content: `test ${window}`, messageCount: 1, share: 1 }],
    })),
  };
}

async function getRoute() {
  return (await import("@/app/api/v1/danmu/realtime-top-messages/route")).GET;
}

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-22T00:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("realtime top messages route cache", () => {
  it("fetches once and reuses the successful result during the two-second TTL", async () => {
    const value = realtimeTopResponse();
    client.getRealtimeTop.mockResolvedValue(value);
    const GET = await getRoute();

    const first = await GET();
    vi.setSystemTime(Date.now() + 1_999);
    const cachedResponses = await Promise.all(Array.from({ length: 100 }, () => GET()));

    expect(client.getRealtimeTop).toHaveBeenCalledTimes(1);
    expect(await first.json()).toEqual(value);
    expect(await Promise.all(cachedResponses.map((response) => response.json())))
      .toEqual(Array.from({ length: 100 }, () => value));
    expect(first.headers.get("Cache-Control")).toBe("public, max-age=0, s-maxage=10, stale-while-revalidate=10");
  });

  it("shares one pending upstream promise across concurrent cold requests", async () => {
    const value = realtimeTopResponse();
    let resolveUpstream!: (result: DanmuRealtimeTopMessagesResponse) => void;
    client.getRealtimeTop.mockReturnValue(new Promise((resolve) => { resolveUpstream = resolve; }));
    const GET = await getRoute();

    const responses = Array.from({ length: 100 }, () => GET());
    expect(client.getRealtimeTop).toHaveBeenCalledTimes(1);

    resolveUpstream(value);
    const bodies = await Promise.all((await Promise.all(responses)).map((response) => response.json()));
    expect(bodies).toEqual(Array.from({ length: 100 }, () => value));
  });

  it("refreshes once after the cache expires and starts TTL at refresh completion", async () => {
    const firstValue = realtimeTopResponse();
    const secondValue = realtimeTopResponse("2026-09-22T00:00:06.000Z");
    let resolveRefresh!: (result: DanmuRealtimeTopMessagesResponse) => void;
    client.getRealtimeTop
      .mockResolvedValueOnce(firstValue)
      .mockReturnValueOnce(new Promise((resolve) => { resolveRefresh = resolve; }));
    const GET = await getRoute();

    await GET();
    vi.setSystemTime(Date.now() + 2_000);
    const refreshes = Array.from({ length: 100 }, () => GET());
    expect(client.getRealtimeTop).toHaveBeenCalledTimes(2);

    vi.setSystemTime(Date.now() + 1_000);
    resolveRefresh(secondValue);
    await Promise.all(refreshes);
    vi.setSystemTime(Date.now() + 1_999);
    expect(await (await GET()).json()).toEqual(secondValue);
    expect(client.getRealtimeTop).toHaveBeenCalledTimes(2);
  });

  it("does not cache a rejection and clears pending so a later request can retry", async () => {
    const value = realtimeTopResponse("2026-09-22T00:00:01.000Z");
    client.getRealtimeTop
      .mockRejectedValueOnce(new Error("upstream failed"))
      .mockResolvedValueOnce(value);
    const GET = await getRoute();

    expect((await GET()).status).toBe(503);
    const recovered = await GET();

    expect(client.getRealtimeTop).toHaveBeenCalledTimes(2);
    expect(recovered.status).toBe(200);
    expect(await recovered.json()).toEqual(value);
  });

  it("shares one failed upstream promise and allows the next request to retry", async () => {
    let rejectUpstream!: (error: Error) => void;
    client.getRealtimeTop.mockReturnValueOnce(new Promise((_, reject) => { rejectUpstream = reject; }));
    const GET = await getRoute();

    const responses = Array.from({ length: 100 }, () => GET());
    expect(client.getRealtimeTop).toHaveBeenCalledTimes(1);

    rejectUpstream(new Error("upstream failed"));
    expect((await Promise.all(responses)).map((response) => response.status)).toEqual(Array(100).fill(503));

    client.getRealtimeTop.mockResolvedValueOnce(realtimeTopResponse("2026-09-22T00:00:01.000Z"));
    expect((await GET()).status).toBe(200);
    expect(client.getRealtimeTop).toHaveBeenCalledTimes(2);
  });
});
