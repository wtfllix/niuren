import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { allowRatingWrite, ratingRequestIp, validRatingOrigin } from "@/lib/rating-security";
import { runtimeConfigurationErrors } from "@/lib/runtime-config";

describe("评分接口限流", () => {
  beforeEach(() => {
    globalThis.niurenRatingRateLimits?.clear();
    globalThis.niurenRatingRateLimitLastSweep = 0;
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("达到窗口上限后拒绝写入", () => {
    expect(allowRatingWrite("ip:one", 2)).toBe(true);
    expect(allowRatingWrite("ip:one", 2)).toBe(true);
    expect(allowRatingWrite("ip:one", 2)).toBe(false);
  });

  it("新键进入时也会清理过期记录", () => {
    expect(allowRatingWrite("ip:old")).toBe(true);
    vi.setSystemTime(161_000);
    expect(allowRatingWrite("ip:new")).toBe(true);
    expect(globalThis.niurenRatingRateLimits?.has("ip:old")).toBe(false);
  });

  it("限制内存中的最大记录数", () => {
    for (let index = 0; index < 10_000; index += 1) {
      expect(allowRatingWrite(`ip:${index}`)).toBe(true);
    }
    expect(allowRatingWrite("ip:overflow")).toBe(false);
    expect(globalThis.niurenRatingRateLimits?.size).toBe(10_000);
  });

  it("只采用反向代理重写的真实 IP", () => {
    const spoofed = new NextRequest("https://example.com", {
      headers: { "cf-connecting-ip": "203.0.113.20" },
    });
    const proxied = new NextRequest("https://example.com", {
      headers: {
        "cf-connecting-ip": "203.0.113.20",
        "x-real-ip": "198.51.100.8",
      },
    });
    expect(ratingRequestIp(spoofed)).toBe("unknown");
    expect(ratingRequestIp(proxied)).toBe("198.51.100.8");
  });

  it("生产环境只接受配置域名的写入来源", () => {
    vi.stubEnv("NODE_ENV", "production");
    const request = new NextRequest("https://attacker.example/api/v1/visitors", {
      headers: { origin: "https://attacker.example" },
    });
    expect(validRatingOrigin(request)).toBe(false);
    vi.unstubAllEnvs();
  });
});

describe("生产运行配置", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("关闭数据库功能时不要求数据库密钥", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RATINGS_ENABLED", "false");
    vi.stubEnv("VISITOR_COUNTER_ENABLED", "false");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("RATING_COOKIE_SECRET", "");
    expect(runtimeConfigurationErrors()).toEqual([]);
  });

  it("启用访客统计时检查数据库和 Cookie 密钥", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RATINGS_ENABLED", "false");
    vi.stubEnv("VISITOR_COUNTER_ENABLED", "true");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("RATING_COOKIE_SECRET", "short");
    expect(runtimeConfigurationErrors()).toHaveLength(2);
  });

  it("拒绝示例数据库密码和 Cookie 密钥", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RATINGS_ENABLED", "true");
    vi.stubEnv("VISITOR_COUNTER_ENABLED", "false");
    vi.stubEnv("DATABASE_URL", "postgresql://niuren:replace-with-password@db:5432/niuren");
    vi.stubEnv("RATING_COOKIE_SECRET", "replace-with-at-least-32-random-characters");
    expect(runtimeConfigurationErrors()).toHaveLength(2);
  });
});
