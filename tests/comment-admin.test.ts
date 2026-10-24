import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ session: vi.fn(), query: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getAuth: () => ({ api: { getSession: mocks.session } }) }));
vi.mock("@/lib/database", () => ({ databaseConfigured: () => true, getDatabasePool: () => ({ query: mocks.query }) }));
import { getCommentAdminIdentity } from "@/lib/comment-admin";

describe("站内管理员授权", () => {
  beforeEach(() => { vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("AUTH_ENABLED", "true"); vi.clearAllMocks(); });
  afterEach(() => vi.unstubAllEnvs());
  it("拒绝只有伪造 Cloudflare 头而没有站内会话的访问", async () => {
    mocks.session.mockResolvedValue(null);
    expect(await getCommentAdminIdentity(new Headers({ "cf-access-jwt-assertion": "spoofed" }))).toBeNull();
    expect(mocks.query).not.toHaveBeenCalled();
  });
  it("每次请求核验当前角色、封禁、邮箱验证和会话有效期", async () => {
    mocks.session.mockResolvedValue({ user: { id: "u", role: "admin" }, session: { id: "s" } });
    mocks.query.mockResolvedValueOnce({ rows: [{ email: "admin@example.net" }] }).mockResolvedValueOnce({ rows: [] });
    expect(await getCommentAdminIdentity(new Headers())).toEqual({ email: "admin@example.net" });
    // The same cached session must lose access immediately after revocation.
    expect(await getCommentAdminIdentity(new Headers())).toBeNull();
    expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining("account.role = 'admin'"), ["u", "s"]);
    for (const part of ['NOT account.banned', 'account."emailVerified"', 'session."expiresAt" > NOW()']) expect(mocks.query.mock.calls[0][0]).toContain(part);
  });
  it("认证关闭和数据库出错时拒绝访问", async () => {
    vi.stubEnv("AUTH_ENABLED", "false");
    expect(await getCommentAdminIdentity(new Headers())).toBeNull();
    vi.stubEnv("AUTH_ENABLED", "true");
    mocks.session.mockRejectedValue(new Error("unavailable"));
    expect(await getCommentAdminIdentity(new Headers())).toBeNull();
  });
  it("测试环境不享有开发环境的免登录权限", async () => {
    vi.stubEnv("NODE_ENV", "test"); mocks.session.mockResolvedValue(null);
    expect(await getCommentAdminIdentity(new Headers())).toBeNull();
  });
});
