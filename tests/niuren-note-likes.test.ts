import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const database = vi.hoisted(() => ({
  connect: vi.fn(),
  query: vi.fn(),
}));

vi.mock("@/lib/database", () => ({
  databaseConfigured: () => true,
  getDatabasePool: () => ({ connect: database.connect, query: database.query }),
}));

vi.mock("@/lib/comment-admin", () => ({
  commentAdminConfigured: () => true,
}));

import {
  getNiurenNotes,
  NiurenNoteNotFoundError,
  setNiurenNoteLike,
  validNiurenNoteCursor,
} from "@/lib/niuren-note-server";

function createClient({ exists = true, count = 1 }: { exists?: boolean; count?: number } = {}) {
  const query = vi.fn(async (sql: string) => {
    if (sql.includes("AS exists")) return { rows: [{ exists }] };
    if (sql.includes("SELECT COUNT(*) AS count FROM niuren_note_likes")) {
      return { rows: [{ count: String(count) }] };
    }
    return { rows: [] };
  });
  return { query, release: vi.fn() };
}

describe("便利贴点赞事务", () => {
  beforeEach(() => {
    database.connect.mockReset();
    database.query.mockReset();
    vi.stubEnv("NIUREN_NOTES_ENABLED", "true");
  });

  afterEach(() => vi.unstubAllEnvs());

  it("重复点赞使用唯一键幂等写入并同步计数", async () => {
    const client = createClient({ count: 1 });
    database.connect.mockResolvedValue(client);

    await expect(setNiurenNoteLike("42", "a".repeat(64), true)).resolves.toEqual({
      likeCount: 1,
      liked: true,
    });
    await expect(setNiurenNoteLike("42", "a".repeat(64), true)).resolves.toEqual({
      likeCount: 1,
      liked: true,
    });

    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining("ON CONFLICT (note_id, device_id_hash) DO NOTHING"),
      ["42", "a".repeat(64)],
    );
    expect(client.query).toHaveBeenCalledWith(
      "UPDATE niuren_notes SET like_count = $2 WHERE id = $1",
      ["42", 1],
    );
    expect(client.query.mock.calls.filter(([sql]) => sql === "COMMIT")).toHaveLength(2);
    expect(client.release).toHaveBeenCalledTimes(2);
  });

  it("取消点赞删除设备记录并把计数归零", async () => {
    const client = createClient({ count: 0 });
    database.connect.mockResolvedValue(client);

    await expect(setNiurenNoteLike("42", "b".repeat(64), false)).resolves.toEqual({
      likeCount: 0,
      liked: false,
    });

    expect(client.query).toHaveBeenCalledWith(
      "DELETE FROM niuren_note_likes WHERE note_id = $1 AND device_id_hash = $2",
      ["42", "b".repeat(64)],
    );
  });

  it("便利贴不存在时回滚事务并释放连接", async () => {
    const client = createClient({ exists: false });
    database.connect.mockResolvedValue(client);

    await expect(setNiurenNoteLike("404", "c".repeat(64), true)).rejects.toBeInstanceOf(
      NiurenNoteNotFoundError,
    );

    expect(client.query).toHaveBeenCalledWith("ROLLBACK");
    expect(client.query).not.toHaveBeenCalledWith("COMMIT");
    expect(client.release).toHaveBeenCalledOnce();
  });
});

describe("便利贴点赞排序", () => {
  beforeEach(() => {
    database.query.mockReset();
    vi.stubEnv("NIUREN_NOTES_ENABLED", "true");
  });

  afterEach(() => vi.unstubAllEnvs());

  it("按点赞数、时间和 ID 稳定排序并生成复合游标", async () => {
    const createdAt = new Date("2026-08-27T12:00:00.000Z");
    const rows = Array.from({ length: 21 }, (_, index) => ({
      id: String(index + 1),
      nickname: `访客${index + 1}`,
      content: "牛人加油",
      status: "approved",
      created_at: createdAt,
      reviewed_at: null,
      like_count: 7,
      liked_by_viewer: false,
    }));
    database.query.mockImplementation(async (sql: string) => (
      sql.includes("SELECT COUNT(*) AS count FROM niuren_notes")
        ? { rows: [{ count: "21" }] }
        : { rows }
    ));

    const result = await getNiurenNotes(undefined, "d".repeat(64), "liked");

    expect(result.notes).toHaveLength(20);
    expect(result.hasMore).toBe(true);
    expect(result.nextCursor).toBe(`7:${createdAt.getTime()}:20`);
    const notesQuery = database.query.mock.calls.find(([sql]) => sql.includes("ORDER BY"));
    expect(notesQuery?.[0]).toContain(
      "ORDER BY note.like_count DESC, note.created_at DESC, note.id DESC",
    );
  });

  it("点赞排序游标携带上一页的点赞数、时间和 ID", async () => {
    const timestamp = new Date("2026-08-27T12:00:00.000Z").getTime();
    const cursor = `7:${timestamp}:20`;
    database.query.mockImplementation(async (sql: string) => (
      sql.includes("SELECT COUNT(*) AS count FROM niuren_notes")
        ? { rows: [{ count: "21" }] }
        : { rows: [] }
    ));

    await getNiurenNotes(cursor, "d".repeat(64), "liked");

    const notesQuery = database.query.mock.calls.find(([sql]) => sql.includes("ORDER BY"));
    expect(notesQuery?.[0]).toContain(
      "(note.like_count, note.created_at, note.id) < ($1::integer, $2::timestamptz, $3::bigint)",
    );
    expect(notesQuery?.[1]).toEqual([
      7,
      new Date(timestamp),
      "20",
      "d".repeat(64),
      21,
    ]);
    expect(validNiurenNoteCursor(cursor, "liked")).toBe(true);
    expect(validNiurenNoteCursor("7:not-a-date:20", "liked")).toBe(false);
    expect(validNiurenNoteCursor("20", "recent")).toBe(true);
  });
});
