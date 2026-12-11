import { afterEach, describe, expect, it, vi } from "vitest";
import { isLocalReadRequest, isLocalSameOriginRequest } from "@/lib/maintenance-security";

afterEach(() => vi.unstubAllEnvs());

describe("local maintenance request boundaries", () => {
  it("allows same-site browser reads without an Origin header", () => {
    vi.stubEnv("NODE_ENV", "development");
    const request = new Request("http://127.0.0.1:3000/api/manage/media-info", {
      headers: { host: "127.0.0.1:3000", "sec-fetch-site": "same-origin" },
    });
    expect(isLocalReadRequest(request)).toBe(true);
    expect(isLocalSameOriginRequest(request)).toBe(false);
  });

  it("rejects cross-site reads and still requires Origin for writes", () => {
    vi.stubEnv("NODE_ENV", "development");
    const crossSite = new Request("http://127.0.0.1:3000/api/manage/media-info", {
      headers: { host: "127.0.0.1:3000", "sec-fetch-site": "cross-site", referer: "https://evil.example/" },
    });
    expect(isLocalReadRequest(crossSite)).toBe(false);

    const sameOriginWrite = new Request("http://127.0.0.1:3000/api/manage/people", {
      method: "POST",
      headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" },
    });
    expect(isLocalSameOriginRequest(sameOriginWrite)).toBe(true);
  });
});
