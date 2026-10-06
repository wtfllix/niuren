import { describe, expect, it, vi } from "vitest";
import { getCachedShanghaiPlayoffPoster, posterCacheKey } from "@/lib/shanghai-playoff-poster-cache";
import { TEMPLATE_VERSION } from "@/lib/shanghai-playoff-poster-layout";

describe("Shanghai playoff poster cache", () => {
  it("single-flights concurrent requests and reuses a completed render", async () => {
    const render = vi.fn(async () => Buffer.from("poster"));
    const results = await Promise.all([
      getCachedShanghaiPlayoffPoster("same-user", "2026-09-26T00:00:00Z", render),
      getCachedShanghaiPlayoffPoster("same-user", "2026-09-26T00:00:00Z", render),
    ]);
    expect(results[0]).toEqual(results[1]);
    await getCachedShanghaiPlayoffPoster("same-user", "2026-09-26T00:00:00Z", render);
    expect(render).toHaveBeenCalledTimes(1);
    expect(posterCacheKey("same-user", "date")).toContain(`:${TEMPLATE_VERSION}:`);
  });

  it("renders again after the prediction changes", async () => {
    const render = vi.fn(async () => Buffer.from("poster"));
    await getCachedShanghaiPlayoffPoster("changed-user", "before", render);
    await getCachedShanghaiPlayoffPoster("changed-user", "after", render);
    expect(render).toHaveBeenCalledTimes(2);
  });

  it("clears rejected pending work so a later request can retry", async () => {
    const render = vi.fn().mockRejectedValueOnce(new Error("failed")).mockResolvedValueOnce(Buffer.from("ok"));
    await expect(getCachedShanghaiPlayoffPoster("retry-user", "date", render)).rejects.toThrow("failed");
    await expect(getCachedShanghaiPlayoffPoster("retry-user", "date", render)).resolves.toEqual(Buffer.from("ok"));
    expect(render).toHaveBeenCalledTimes(2);
  });
});
