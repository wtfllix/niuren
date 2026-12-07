import { describe, expect, it } from "vitest";
import {
  assertSafePublicHost,
  CinemaVideoLinkError,
  isPrivateOrReservedIp,
  normalizeSavedCinemaVideo,
  parseCinemaVideoInput,
  resolveCinemaVideoInput,
} from "@/lib/cinema/video-link";
import { resolveAndFetchCinemaMetadata } from "@/lib/cinema/metadata";
import { parseDurationInput, formatDurationSeconds } from "@/lib/cinema/types";

const publicLookup = async () => [{ address: "110.242.68.66" }];

describe("cinema video link validation and normalization", () => {
  it("normalizes standard bilibili URLs, pure BVIDs, and part numbers", () => {
    expect(parseCinemaVideoInput("BV1xx411c7mD")).toEqual({
      kind: "video",
      platform: "bilibili",
      externalId: "BV1xx411c7mD",
      part: 1,
      sourceUrl: "https://www.bilibili.com/video/BV1xx411c7mD/",
    });

    expect(parseCinemaVideoInput("http://m.bilibili.com/video/BV1xx411c7mD?spm_id_from=333.999&p=1")).toEqual({
      kind: "video",
      platform: "bilibili",
      externalId: "BV1xx411c7mD",
      part: 1,
      sourceUrl: "https://www.bilibili.com/video/BV1xx411c7mD/",
    });

    expect(parseCinemaVideoInput("https://www.bilibili.com/video/BV1xx411c7mD/?p=3&vd_source=abc")).toEqual({
      kind: "video",
      platform: "bilibili",
      externalId: "BV1xx411c7mD",
      part: 3,
      sourceUrl: "https://www.bilibili.com/video/BV1xx411c7mD/?p=3",
    });

    expect(parseCinemaVideoInput("https://b23.tv/abc123XYZ")).toEqual({
      kind: "short",
      shortUrl: "https://b23.tv/abc123XYZ",
    });
  });

  it("rejects unsafe protocols, non-whitelisted hosts, userinfo, ports, HTML, and invalid parts", () => {
    const badInputs = [
      "",
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "file:///etc/passwd",
      "<iframe src='https://player.bilibili.com'></iframe>",
      "https://evil.example.com/video/BV1xx411c7mD",
      "https://bilibili.com.evil.com/video/BV1xx411c7mD",
      "https://user:pass@www.bilibili.com/video/BV1xx411c7mD",
      "https://www.bilibili.com:8443/video/BV1xx411c7mD",
      "https://www.bilibili.com/video/BV1xx411c7mD/?p=0",
      "https://www.bilibili.com/video/BV1xx411c7mD/?p=-2",
      "https://www.bilibili.com/video/BV1xx411c7mD/?p=abc",
      "https://www.bilibili.com/video/BV1xx411c7mD/?p=10001",
      "https://www.bilibili.com/video/BV1xx411c7mD/?p=2&p=3",
      "https://b23.tv/a/b/c",
    ];
    for (const input of badInputs) {
      expect(() => parseCinemaVideoInput(input)).toThrow(CinemaVideoLinkError);
    }

    // Saving directly with an unresolved short link is blocked.
    expect(() => normalizeSavedCinemaVideo("https://b23.tv/abc123")).toThrow(CinemaVideoLinkError);
  });

  it("identifies private and reserved IPs for SSRF protection", async () => {
    for (const ip of ["127.0.0.1", "10.0.0.1", "172.16.0.5", "192.168.1.1", "169.254.169.254", "::1", "fc00::1", "fe80::1", "::ffff:127.0.0.1"]) {
      expect(isPrivateOrReservedIp(ip)).toBe(true);
    }
    expect(isPrivateOrReservedIp("110.242.68.66")).toBe(false);

    await expect(assertSafePublicHost("localhost", publicLookup)).rejects.toThrow(CinemaVideoLinkError);
    await expect(assertSafePublicHost("127.0.0.1", publicLookup)).rejects.toThrow(CinemaVideoLinkError);
    await expect(assertSafePublicHost("b23.tv", async () => [{ address: "169.254.169.254" }])).rejects.toThrow(CinemaVideoLinkError);
    await expect(assertSafePublicHost("b23.tv", publicLookup)).resolves.toBeUndefined();
  });

  it("resolves safe b23.tv redirects and rejects malicious redirects or timeouts", async () => {
    const resolved = await resolveCinemaVideoInput("https://b23.tv/good123", {
      lookupFn: publicLookup,
      fetchImpl: async () => new Response(null, {
        status: 302,
        headers: { location: "https://www.bilibili.com/video/BV1xx411c7mD/?p=4&spm_id_from=share" },
      }),
    });
    expect(resolved).toEqual({
      platform: "bilibili",
      externalId: "BV1xx411c7mD",
      part: 4,
      sourceUrl: "https://www.bilibili.com/video/BV1xx411c7mD/?p=4",
    });

    await expect(resolveCinemaVideoInput("https://b23.tv/evil", {
      lookupFn: publicLookup,
      fetchImpl: async () => new Response(null, {
        status: 302,
        headers: { location: "http://169.254.169.254/latest/meta-data/" },
      }),
    })).rejects.toThrow(CinemaVideoLinkError);

    await expect(resolveCinemaVideoInput("https://b23.tv/timeout", {
      lookupFn: publicLookup,
      fetchImpl: async () => { throw new Error("ETIMEDOUT"); },
    })).rejects.toThrow(CinemaVideoLinkError);
  });

  it("extracts per-part duration and degrades gracefully when metadata fetch fails", async () => {
    const multiPart = await resolveAndFetchCinemaMetadata("https://www.bilibili.com/video/BV1xx411c7mD/?p=2", {
      lookupFn: publicLookup,
      downloadCover: false,
      fetchImpl: async () => new Response(JSON.stringify({
        code: 0,
        data: {
          bvid: "BV1xx411c7mD",
          title: "恐怖游戏联机录像",
          duration: 7200,
          pubdate: 1700000000,
          owner: { name: "牛棚切片组" },
          pages: [
            { page: 1, part: "上半场", duration: 3600 },
            { page: 2, part: "下半场反转", duration: 1845 },
          ],
        },
      }), { status: 200 }),
    });
    expect(multiPart.metadataFetched).toBe(true);
    expect(multiPart.durationSeconds).toBe(1845);
    expect(multiPart.title).toContain("P2 下半场反转");
    expect(multiPart.author).toBe("牛棚切片组");

    // Non-existent part is rejected when pages list is known.
    await expect(resolveAndFetchCinemaMetadata("https://www.bilibili.com/video/BV1xx411c7mD/?p=5", {
      lookupFn: publicLookup,
      downloadCover: false,
      fetchImpl: async () => new Response(JSON.stringify({
        code: 0,
        data: {
          bvid: "BV1xx411c7mD",
          title: "测试合集",
          pages: [{ page: 1, part: "P1", duration: 120 }],
        },
      }), { status: 200 }),
    })).rejects.toThrow(CinemaVideoLinkError);

    // Network failure degrades gracefully while keeping canonical link.
    const degraded = await resolveAndFetchCinemaMetadata("BV1xx411c7mD", {
      lookupFn: publicLookup,
      downloadCover: false,
      fetchImpl: async () => { throw new Error("network down"); },
    });
    expect(degraded.metadataFetched).toBe(false);
    expect(degraded.video.sourceUrl).toBe("https://www.bilibili.com/video/BV1xx411c7mD/");
    expect(degraded.warning).toBeTruthy();
  });

  it("parses and formats duration inputs", () => {
    expect(parseDurationInput("12:34")).toBe(754);
    expect(parseDurationInput("1:05:20")).toBe(3920);
    expect(parseDurationInput("")).toBeNull();
    expect(formatDurationSeconds(754)).toBe("12:34");
    expect(formatDurationSeconds(3920)).toBe("1:05:20");
    expect(() => parseDurationInput("12:99")).toThrow();
  });
});
