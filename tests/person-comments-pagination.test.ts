import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const database = vi.hoisted(() => ({
  query: vi.fn(),
}));

vi.mock("@/lib/database", () => ({
  databaseConfigured: () => true,
  getDatabasePool: () => ({ query: database.query }),
}));

vi.mock("@/lib/comment-admin", () => ({
  commentAdminConfigured: () => true,
}));

import { getApprovedComments, PUBLIC_COMMENT_PAGE_SIZE } from "@/lib/comment-server";

function commentRows(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: String(index + 1),
    person_id: "person-1",
    content: `第 ${index + 1} 条留言`,
    status: "approved",
    created_at: new Date(`2026-08-${String(27 - index).padStart(2, "0")}T12:00:00.000Z`),
    reviewed_at: new Date(`2026-08-${String(27 - index).padStart(2, "0")}T13:00:00.000Z`),
  }));
}

describe("女嘉宾公开留言分页", () => {
  beforeEach(() => {
    database.query.mockReset();
    vi.stubEnv("COMMENTS_ENABLED", "true");
  });

  afterEach(() => vi.unstubAllEnvs());

  it("首屏多取一条判断下一页并返回游标", async () => {
    database.query.mockImplementation(async (sql: string) => (
      sql.includes("SELECT COUNT(*) AS count")
        ? { rows: [{ count: "35" }] }
        : { rows: commentRows(PUBLIC_COMMENT_PAGE_SIZE + 1) }
    ));

    const result = await getApprovedComments("person-1");

    expect(result.comments).toHaveLength(PUBLIC_COMMENT_PAGE_SIZE);
    expect(result.count).toBe(35);
    expect(result.hasMore).toBe(true);
    expect(result.nextCursor).toBe(String(PUBLIC_COMMENT_PAGE_SIZE));
    const pageQuery = database.query.mock.calls.find(([sql]) => sql.includes("ORDER BY"));
    expect(pageQuery?.[1]).toEqual(["person-1", PUBLIC_COMMENT_PAGE_SIZE + 1]);
  });

  it("下一页按审核时间和 ID 从游标之后继续读取", async () => {
    database.query.mockImplementation(async (sql: string) => (
      sql.includes("SELECT COUNT(*) AS count")
        ? { rows: [{ count: "35" }] }
        : { rows: commentRows(4) }
    ));

    const result = await getApprovedComments("person-1", "10");

    expect(result.hasMore).toBe(false);
    expect(result.nextCursor).toBeNull();
    const pageQuery = database.query.mock.calls.find(([sql]) => sql.includes("ORDER BY"));
    expect(pageQuery?.[0]).toContain("AND (reviewed_at, id) <");
    expect(pageQuery?.[1]).toEqual(["person-1", "10", PUBLIC_COMMENT_PAGE_SIZE + 1]);
  });
});
