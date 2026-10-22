import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ACCOUNT_EVENT_STICKER_IDS, ACCOUNT_HONORS, type HonorDefinition } from "@/lib/account-honors";
import { buildUserHonorCollection } from "@/lib/account-honor-server";

type TimelineEventFixture = { id: string; title: string; date: string };
const events = JSON.parse(readFileSync("content/timeline-events.json", "utf8")) as TimelineEventFixture[];

describe("event sticker definitions", () => {
  it("keeps one sticker for every timeline event with a local image", () => {
    expect(ACCOUNT_EVENT_STICKER_IDS).toHaveLength(events.length);
    for (const event of events) {
      const honor = ACCOUNT_HONORS.find((entry) => entry.id === event.id) as HonorDefinition | undefined;
      expect(ACCOUNT_EVENT_STICKER_IDS).toContain(event.id);
      expect(honor).toMatchObject({
        id: event.id,
        label: event.title,
        type: "sticker",
        shape: "circle",
        category: "event",
      });
      expect(honor?.imageUrl).toBe(`/images/account/honors/events/${event.id}.webp`);
      expect(existsSync(`public${honor!.imageUrl}`)).toBe(true);
    }
  });

  it("shows the rating and approved-comment steps while locked", () => {
    const eventId = ACCOUNT_EVENT_STICKER_IDS[0]!;
    const collection = buildUserHonorCollection(
      [],
      0,
      undefined,
      new Map([[eventId, { rated: true, commented: false }]]),
    );
    const sticker = collection.find((honor) => honor.id === eventId);
    expect(sticker?.owned).toBe(false);
    expect(sticker?.requirements).toEqual([
      { label: "行程评分", done: true },
      { label: "留言审核通过", done: false },
    ]);
  });

  it("keeps both backfill SQL files in sync with the documented sticker IDs", () => {
    for (const file of ["scripts/sql/event-stickers/10-preview.sql", "scripts/sql/event-stickers/20-apply.sql"]) {
      const source = readFileSync(file, "utf8");
      const ids = [...source.matchAll(/\('(event_[^']+)'\)/g)].map((match) => match[1]);
      expect(new Set(ids).size).toBe(ids.length);
      expect([...ids].sort()).toEqual([...ACCOUNT_EVENT_STICKER_IDS].sort());
    }
  });

  it("defaults both steps to incomplete when no progress is supplied", () => {
    const eventId = ACCOUNT_EVENT_STICKER_IDS[0]!;
    const collection = buildUserHonorCollection([], 0);
    const sticker = collection.find((honor) => honor.id === eventId);
    expect(sticker?.requirements).toEqual([
      { label: "行程评分", done: false },
      { label: "留言审核通过", done: false },
    ]);
  });
});
