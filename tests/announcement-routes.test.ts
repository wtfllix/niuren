import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ accountSession: vi.fn(), requireAccount: vi.fn(), current: vi.fn(), acknowledge: vi.fn() }));
vi.mock("@/lib/account-server", () => ({
  AccountError: class AccountError extends Error { constructor(message: string, public status = 400) { super(message); } },
  accountSession: mocks.accountSession,
  requireAccount: mocks.requireAccount,
}));
vi.mock("@/lib/announcement-server", () => ({
  AnnouncementError: class AnnouncementError extends Error { constructor(message: string, public status = 400) { super(message); } },
  getCurrentAnnouncementForUser: mocks.current,
  acknowledgeAnnouncement: mocks.acknowledge,
}));

import { GET } from "@/app/api/announcements/current/route";
import { POST } from "@/app/api/announcements/[id]/acknowledge/route";
import { AccountError } from "@/lib/account-server";
import { AnnouncementError } from "@/lib/announcement-server";

const id = "40ffc32f-60af-4a97-9ab6-2be6a318362c";
const post = (version = 1) => new NextRequest(`http://localhost/api/announcements/${id}/acknowledge`, {
  method: "POST", headers: { Origin: "http://localhost", "Content-Type": "application/json" }, body: JSON.stringify({ version }),
});

describe("announcement routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.accountSession.mockResolvedValue({ user: { id: "user" } });
    mocks.requireAccount.mockResolvedValue({ user: { id: "user" } });
    mocks.current.mockResolvedValue(null);
    mocks.acknowledge.mockResolvedValue({ acknowledged: true });
  });

  it("returns no announcement for unauthenticated users without querying announcements", async () => {
    mocks.accountSession.mockResolvedValueOnce(null);
    expect(await (await GET(new NextRequest("http://localhost/api/announcements/current"))).json()).toEqual({ announcement: null });
    expect(mocks.current).not.toHaveBeenCalled();
  });

  it("returns null with no active announcement and only minimal fields for an active one", async () => {
    expect(await (await GET(new NextRequest("http://localhost/api/announcements/current"))).json()).toEqual({ announcement: null });
    mocks.current.mockResolvedValueOnce({ id, title: "标题", content: "正文", imageUrl: null, imageAlt: null, version: 2, requireAcknowledgement: true, audience: "authenticated", isActive: true, startsAt: null, endsAt: null, createdAt: "secret", updatedAt: "secret" });
    expect(await (await GET(new NextRequest("http://localhost/api/announcements/current"))).json()).toEqual({ announcement: { id, title: "标题", content: "正文", imageUrl: null, imageAlt: null, version: 2, requireAcknowledgement: true } });
    mocks.current.mockResolvedValueOnce({ id, title: "配图标题", content: "正文", imageUrl: "/images/announcements/event.webp", imageAlt: "活动配图", version: 3, requireAcknowledgement: true });
    expect((await (await GET(new NextRequest("http://localhost/api/announcements/current"))).json()).announcement).toMatchObject({ imageUrl: "/images/announcements/event.webp", imageAlt: "活动配图" });
  });

  it("rejects unauthenticated, missing, and version-mismatched acknowledgements", async () => {
    mocks.requireAccount.mockRejectedValueOnce(new AccountError("请先登录。", 401));
    expect((await POST(post(), { params: Promise.resolve({ id }) })).status).toBe(401);
    mocks.acknowledge.mockRejectedValueOnce(new AnnouncementError("公告不存在。", 409));
    expect((await POST(post(), { params: Promise.resolve({ id }) })).status).toBe(409);
    mocks.acknowledge.mockRejectedValueOnce(new AnnouncementError("版本已更新。", 409));
    expect((await POST(post(1), { params: Promise.resolve({ id }) })).status).toBe(409);
  });

  it("acknowledges valid announcements idempotently and current then returns null", async () => {
    expect((await POST(post(), { params: Promise.resolve({ id }) })).status).toBe(200);
    expect((await POST(post(), { params: Promise.resolve({ id }) })).status).toBe(200);
    expect(mocks.acknowledge).toHaveBeenCalledTimes(2);
    mocks.current.mockResolvedValueOnce(null);
    expect(await (await GET(new NextRequest("http://localhost/api/announcements/current"))).json()).toEqual({ announcement: null });
  });
});
