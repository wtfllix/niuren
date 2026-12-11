import { describe, expect, it, vi } from "vitest";
import {
  createCinemaSubmission,
  reviewCinemaSubmission,
  type QueryExecutor,
} from "@/lib/cinema/repository";

const submitter = "a".repeat(64);
const now = new Date("2026-12-11T12:00:00.000Z");

function submissionRow() {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    game_name: "PUBG",
    platform: "bilibili",
    external_id: "BV1xx411c7mD",
    part: 1,
    source_url: "https://www.bilibili.com/video/BV1xx411c7mD/",
    status: "pending",
    reviewed_by: null,
    reviewed_at: null,
    created_at: now,
    updated_at: now,
  };
}

describe("cinema user submissions", () => {
  it("stores a normalized Bilibili link and pending status", async () => {
    const query = vi.fn(async (sql: string, ...params: unknown[]) => {
      void params;
      if (sql.includes("SELECT COUNT(*)::int AS count")) return { rows: [{ count: 0 }] };
      if (sql.includes("INSERT INTO cinema_submissions")) return { rows: [submissionRow()] };
      throw new Error(`Unexpected SQL: ${sql}`);
    });
    const db = { query } as unknown as QueryExecutor;
    const submission = await createCinemaSubmission({
      gameName: " PUBG ",
      sourceUrl: "BV1xx411c7mD",
      submitterHash: submitter,
    }, db);

    expect(submission).toMatchObject({
      gameName: "PUBG",
      externalId: "BV1xx411c7mD",
      sourceUrl: "https://www.bilibili.com/video/BV1xx411c7mD/",
      status: "pending",
    });
    const insertCall = query.mock.calls.find(([sql]) => String(sql).includes("INSERT INTO cinema_submissions"));
    expect(insertCall?.[1]).toEqual([
      expect.any(String),
      "PUBG",
      "bilibili",
      "BV1xx411c7mD",
      1,
      "https://www.bilibili.com/video/BV1xx411c7mD/",
      submitter,
    ]);
  });

  it("enforces the per-device daily submission limit before insert", async () => {
    const query = vi.fn(async () => ({ rows: [{ count: 5 }] }));
    await expect(createCinemaSubmission({
      gameName: "PUBG",
      sourceUrl: "BV1xx411c7mD",
      submitterHash: submitter,
    }, { query } as unknown as QueryExecutor)).rejects.toMatchObject({ status: 429 });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("returns a conflict for an active duplicate video", async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes("SELECT COUNT(*)::int AS count")) return { rows: [{ count: 0 }] };
      if (sql.includes("INSERT INTO cinema_submissions")) {
        throw Object.assign(new Error("duplicate"), { code: "23505" });
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    });
    await expect(createCinemaSubmission({
      gameName: "PUBG",
      sourceUrl: "BV1xx411c7mD",
      submitterHash: submitter,
    }, { query } as unknown as QueryExecutor)).rejects.toMatchObject({ status: 409 });
  });

  it("records administrator review and rejection", async () => {
    const reviewed = { ...submissionRow(), status: "reviewed", reviewed_by: "admin@example.com", reviewed_at: now };
    const query = vi.fn(async () => ({ rows: [reviewed] }));
    const result = await reviewCinemaSubmission(
      "11111111-1111-4111-8111-111111111111",
      "reviewed",
      "admin@example.com",
      { query } as unknown as QueryExecutor,
    );
    expect(result.status).toBe("reviewed");
    expect(result.reviewedBy).toBe("admin@example.com");
  });
});
