import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  acknowledgeAnnouncement,
  AnnouncementError,
  currentAnnouncementSql,
  getCurrentAnnouncementForUser,
  isValidAnnouncementImageUrl,
  saveAnnouncement,
} from "@/lib/announcement-server";

const now = new Date("2026-09-30T04:00:00.000Z");
type Fixture = { id: string; isActive: boolean; audience: string; startsAt: Date | null; endsAt: Date | null; version: number; acknowledgements?: Array<{ userId: string; version: number }> };

function currentQuery(fixtures: Fixture[]) {
  return { query: vi.fn(async (_sql: string, values: unknown[]) => {
    const userId = String(values[0]);
    const item = fixtures.filter((entry) => entry.isActive && entry.audience === "authenticated"
      && (!entry.startsAt || entry.startsAt <= now) && (!entry.endsAt || entry.endsAt > now)
      && !entry.acknowledgements?.some((ack) => ack.userId === userId && ack.version === entry.version))[0];
    return { rows: item ? [{ ...item, title: "公告", content: "正文", requireAcknowledgement: true, createdAt: now, updatedAt: now }] : [] };
  }) };
}

describe("announcement server", () => {
  it("uses explicit authenticated, active, time-window, version acknowledgement filters and stable ordering", () => {
    expect(currentAnnouncementSql).toContain("announcement.is_active=TRUE");
    expect(currentAnnouncementSql).toContain("announcement.audience='authenticated'");
    expect(currentAnnouncementSql).toContain("announcement.require_acknowledgement=TRUE");
    expect(currentAnnouncementSql).toContain("(announcement.starts_at IS NULL OR announcement.starts_at<=NOW())");
    expect(currentAnnouncementSql).toContain("(announcement.ends_at IS NULL OR announcement.ends_at>NOW())");
    expect(currentAnnouncementSql).toContain("acknowledgement.version=announcement.version");
    expect(currentAnnouncementSql).toContain("ORDER BY announcement.starts_at DESC NULLS LAST,announcement.created_at DESC,announcement.id DESC");
  });

  it.each([
    ["no active announcement", []],
    ["future announcement", [{ id: "future", isActive: true, audience: "authenticated", startsAt: new Date("2026-10-01T00:00:00Z"), endsAt: null, version: 1 }]],
    ["expired announcement", [{ id: "expired", isActive: true, audience: "authenticated", startsAt: null, endsAt: new Date("2026-09-29T00:00:00Z"), version: 1 }]],
    ["inactive announcement", [{ id: "inactive", isActive: false, audience: "authenticated", startsAt: null, endsAt: null, version: 1 }]],
    ["unsupported audience", [{ id: "all", isActive: true, audience: "all", startsAt: null, endsAt: null, version: 1 }]],
    ["acknowledged current version", [{ id: "read", isActive: true, audience: "authenticated", startsAt: null, endsAt: null, version: 2, acknowledgements: [{ userId: "user", version: 2 }] }]],
  ])("returns no announcement for %s", async (_label, fixtures) => {
    expect(await getCurrentAnnouncementForUser("user", currentQuery(fixtures as Fixture[]) as never)).toBeNull();
  });

  it("returns an active announcement and shows a newer version after only the old version was acknowledged", async () => {
    const active: Fixture = { id: "current", isActive: true, audience: "authenticated", startsAt: null, endsAt: null, version: 2, acknowledgements: [{ userId: "user", version: 1 }] };
    expect((await getCurrentAnnouncementForUser("user", currentQuery([active]) as never))?.id).toBe("current");
  });

  it("accepts only safe local announcement image paths", () => {
    expect(isValidAnnouncementImageUrl(null)).toBe(true);
    expect(isValidAnnouncementImageUrl("/images/announcements/shanghai-playoffs.webp")).toBe(true);
    expect(isValidAnnouncementImageUrl("javascript:alert(1)")).toBe(false);
    expect(isValidAnnouncementImageUrl("data:text/html,test")).toBe(false);
    expect(isValidAnnouncementImageUrl("https://example.com/image.webp")).toBe(false);
    expect(isValidAnnouncementImageUrl("/images/announcements/../secret.webp")).toBe(false);
  });

  it("saves uploaded and legacy image URLs with required descriptions", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ id: "saved", createdAt: now, updatedAt: now }] });
    const input = { title: "配图公告", content: "正文", version: 1, imageAlt: "活动海报", startsAt: null, endsAt: null, isActive: true };
    for (const imageUrl of [`/api/announcement-images/${"a".repeat(64)}.webp`, "/images/announcements/old.png"]) {
      await saveAnnouncement({ ...input, imageUrl }, { query } as never);
      expect(query.mock.lastCall?.[1]).toEqual(expect.arrayContaining([imageUrl, "活动海报"]));
      await expect(saveAnnouncement({ ...input, imageUrl, imageAlt: "" }, { query } as never)).rejects.toThrow("图片说明");
    }
    await expect(saveAnnouncement({ ...input, imageUrl: "https://other.test/image.webp" }, { query } as never)).rejects.toThrow("站内公告图片");
    await saveAnnouncement({ ...input, imageUrl: null }, { query } as never);
    expect(query.mock.lastCall?.[1].slice(2, 4)).toEqual([null, null]);
  });

  it("accepts valid and duplicate acknowledgements but rejects an ineligible announcement", async () => {
    const valid = { query: vi.fn().mockResolvedValue({ rows: [{ valid: true }] }) };
    await expect(acknowledgeAnnouncement("user", "40ffc32f-60af-4a97-9ab6-2be6a318362c", 1, valid as never)).resolves.toEqual({ acknowledged: true });
    await expect(acknowledgeAnnouncement("user", "40ffc32f-60af-4a97-9ab6-2be6a318362c", 1, valid as never)).resolves.toEqual({ acknowledged: true });
    const invalid = { query: vi.fn().mockResolvedValue({ rows: [{ valid: false }] }) };
    await expect(acknowledgeAnnouncement("user", "40ffc32f-60af-4a97-9ab6-2be6a318362c", 2, invalid as never)).rejects.toBeInstanceOf(AnnouncementError);
  });

  it("keeps acknowledgement ownership attached to accounts and versions", () => {
    const migration = readFileSync("deploy/postgres/029-announcements.sql", "utf8");
    expect(migration).toContain("PRIMARY KEY (announcement_id, user_id, version)");
    expect(migration).toContain("REFERENCES auth_users(id) ON DELETE CASCADE");
    expect(migration).toContain("audience IN ('all', 'anonymous', 'authenticated')");
    expect(migration).toContain("image_url TEXT");
    expect(migration).toContain("image_alt TEXT");
  });
});
