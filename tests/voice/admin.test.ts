import { beforeEach, describe, expect, it, vi } from "vitest";
const verify = vi.hoisted(() => vi.fn());
vi.mock("@/lib/comment-admin", () => ({ getCommentAdminIdentity: verify }));
import { getVoiceAdminIdentity } from "../../lib/voice/admin";
beforeEach(() => vi.clearAllMocks());
describe("voice management reuses site admin validation", () => {
  it("passes the original site session headers to the shared role check", async () => {
    verify.mockResolvedValue({ email: "admin@niu123.net" });
    const headers = new Headers({ cookie: "niuren_auth.session_token=site-session" });
    expect(await getVoiceAdminIdentity(headers)).toEqual({ email: "admin@niu123.net" });
    expect(verify).toHaveBeenCalledExactlyOnceWith(headers);
  });
  it("does not retry failed authorization using a Cloudflare cookie", async () => {
    verify.mockResolvedValue(null);
    const headers = new Headers({ cookie: "CF_Authorization=trusted.jwt.signature" });
    expect(await getVoiceAdminIdentity(headers)).toBeNull();
    expect(verify).toHaveBeenCalledExactlyOnceWith(headers);
  });
});
