import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const database = vi.hoisted(() => ({ query: vi.fn() }));

vi.mock("@/lib/database", () => ({
  databaseConfigured: () => true,
  getDatabasePool: () => ({ query: database.query }),
}));

vi.mock("@/lib/comment-admin", () => ({ commentAdminConfigured: () => true }));

import { PUBLIC_COMMENT_PAGE_SIZE } from "@/lib/comment-server";
import { getApprovedEventComments } from "@/lib/event-comment-server";

function commentRows(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: String(index + 1),
    event_id: "event-test",
    content: `第 ${index + 1} 条行程留言`,
    status: "approved",
    created_at: new Date(`2026-08-${String(27 - index).padStart(2, "0")}T12:00:00.000Z`),
    reviewed_at: new Date(`2026-08-${String(27 - index).padStart(2, "0")}T13:00:00.000Z`),
  }));
}

describe("行程节点公开留言分页", () => {
  beforeEach(() => {
    database.query.mockReset();
    vi.stubEnv("COMMENTS_ENABLED", "true");
  });

  afterEach(() => vi.unstubAllEnvs());

  it("按事件筛选并返回下一页游标", async () => {
    database.query.mockImplementation(async (sql: string) => (
      sql.includes("SELECT COUNT(*) AS count")
        ? { rows: [{ count: "16" }] }
        : { rows: commentRows(PUBLIC_COMMENT_PAGE_SIZE + 1) }
    ));

    const result = await getApprovedEventComments("event-test");

    expect(result.comments).toHaveLength(PUBLIC_COMMENT_PAGE_SIZE);
    expect(result.count).toBe(16);
    expect(result.hasMore).toBe(true);
    expect(result.nextCursor).toBe(String(PUBLIC_COMMENT_PAGE_SIZE));
    const pageQuery = database.query.mock.calls.find(([sql]) => sql.includes("ORDER BY"));
    expect(pageQuery?.[1]).toEqual(["event-test", PUBLIC_COMMENT_PAGE_SIZE + 1]);
  });
});
