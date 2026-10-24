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

  it("开发环境接受相同端口的 localhost 和 127.0.0.1", () => {
    vi.stubEnv("NODE_ENV", "development");
    const request = new NextRequest("http://localhost:3000/api/manage/tournaments/shanghai-2026", {
      headers: { origin: "http://127.0.0.1:3000" },
    });
    expect(validRatingOrigin(request)).toBe(true);
    vi.unstubAllEnvs();
  });

  it("开发环境接受与请求 Host 一致的局域网来源", () => {
    vi.stubEnv("NODE_ENV", "development");
    const request = new NextRequest("http://localhost:3000/api/auth/sign-in/email-otp", {
      headers: { host: "10.0.0.110:3000", origin: "http://10.0.0.110:3000" },
    });
    expect(validRatingOrigin(request)).toBe(true);
    vi.unstubAllEnvs();
  });

  it("开发环境仍拒绝与请求 Host 不一致的局域网来源", () => {
    vi.stubEnv("NODE_ENV", "development");
    const request = new NextRequest("http://localhost:3000/api/auth/sign-in/email-otp", {
      headers: { host: "10.0.0.110:3000", origin: "http://10.0.0.99:3000" },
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

  it("启用留言时要求站内登录审核配置", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RATINGS_ENABLED", "false");
    vi.stubEnv("VISITOR_COUNTER_ENABLED", "false");
    vi.stubEnv("COMMENTS_ENABLED", "true");
    vi.stubEnv("DATABASE_URL", "postgresql://niuren:strong-password@db:5432/niuren");
    vi.stubEnv("RATING_COOKIE_SECRET", "a-secure-cookie-secret-with-32-characters");
    vi.stubEnv("AUTH_ENABLED", "false");
    vi.stubEnv("CF_ACCESS_TEAM_DOMAIN", "");
    vi.stubEnv("CF_ACCESS_AUD", "");
    vi.stubEnv("COMMENT_ADMIN_EMAILS", "");
    expect(runtimeConfigurationErrors()).toEqual([
      "启用公开留言时必须开启站内登录，以便管理员审核。",
    ]);
  });

  it("启用便利贴时也要求统一审核配置", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RATINGS_ENABLED", "false");
    vi.stubEnv("VISITOR_COUNTER_ENABLED", "false");
    vi.stubEnv("COMMENTS_ENABLED", "false");
    vi.stubEnv("NIUREN_NOTES_ENABLED", "true");
    vi.stubEnv("DATABASE_URL", "postgresql://niuren:strong-password@db:5432/niuren");
    vi.stubEnv("RATING_COOKIE_SECRET", "a-secure-cookie-secret-with-32-characters");
    vi.stubEnv("AUTH_ENABLED", "false");
    vi.stubEnv("CF_ACCESS_TEAM_DOMAIN", "");
    vi.stubEnv("CF_ACCESS_AUD", "");
    vi.stubEnv("COMMENT_ADMIN_EMAILS", "");
    expect(runtimeConfigurationErrors()).toEqual([
      "启用公开留言时必须开启站内登录，以便管理员审核。",
    ]);
  });

  it("启用弹幕热榜互动时要求数据库和匿名设备密钥", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RATINGS_ENABLED", "false");
    vi.stubEnv("VISITOR_COUNTER_ENABLED", "false");
    vi.stubEnv("COMMENTS_ENABLED", "false");
    vi.stubEnv("NIUREN_NOTES_ENABLED", "false");
    vi.stubEnv("DANMU_HOT_RANKING_ENABLED", "true");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("RATING_COOKIE_SECRET", "");
    expect(runtimeConfigurationErrors()).toHaveLength(2);
  });

  it("接受完整的留言审核配置", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RATINGS_ENABLED", "false");
    vi.stubEnv("VISITOR_COUNTER_ENABLED", "false");
    vi.stubEnv("COMMENTS_ENABLED", "true");
    vi.stubEnv("DATABASE_URL", "postgresql://niuren:strong-password@db:5432/niuren");
    vi.stubEnv("RATING_COOKIE_SECRET", "a-secure-cookie-secret-with-32-characters");
    vi.stubEnv("AUTH_ENABLED", "true");
    vi.stubEnv("BETTER_AUTH_SECRET", "independent-auth-secret-at-least-32-characters");
    vi.stubEnv("BETTER_AUTH_URL", "https://niu123.net");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://niu123.net");
    for (const key of ["TENCENT_SES_SECRET_ID", "TENCENT_SES_SECRET_KEY", "TENCENT_SES_REGION", "TENCENT_SES_FROM"]) vi.stubEnv(key, "test-setting");
    vi.stubEnv("TENCENT_SES_TEMPLATE_ID", "1");
    expect(runtimeConfigurationErrors()).toEqual([]);
  });

  it("启用主播工作台时要求共享密码和可靠的会话签名密钥", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RATINGS_ENABLED", "false");
    vi.stubEnv("VISITOR_COUNTER_ENABLED", "false");
    vi.stubEnv("DANMU_HOT_RANKING_ENABLED", "false");
    vi.stubEnv("DANMU_API_BASE_URL", "https://listener.example.com");
    vi.stubEnv("DANMU_EXTERNAL_ROOM_ID", "116864");
    vi.stubEnv("DANMU_STUDIO_PASSWORD", "");
    vi.stubEnv("DANMU_STUDIO_SESSION_SECRET", "short");
    vi.stubEnv("BETTER_AUTH_SECRET", "");
    vi.stubEnv("RATING_COOKIE_SECRET", "");
    expect(runtimeConfigurationErrors()).toEqual([
      "启用主播工作台时必须设置 DANMU_STUDIO_PASSWORD。",
      "主播工作台会话签名密钥必须至少为 32 个字符。",
    ]);
  });

  it("接受完整的主播工作台密码配置", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RATINGS_ENABLED", "false");
    vi.stubEnv("VISITOR_COUNTER_ENABLED", "false");
    vi.stubEnv("DANMU_HOT_RANKING_ENABLED", "false");
    vi.stubEnv("DANMU_API_BASE_URL", "https://listener.example.com");
    vi.stubEnv("DANMU_EXTERNAL_ROOM_ID", "116864");
    vi.stubEnv("DANMU_STUDIO_PASSWORD", "test-studio-password");
    vi.stubEnv("DANMU_STUDIO_SESSION_SECRET", "studio-session-secret-at-least-32-characters");
    expect(runtimeConfigurationErrors()).toEqual([]);
  });
});
