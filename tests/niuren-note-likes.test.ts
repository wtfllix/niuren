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
  setNiurenNotePinned,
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

  it("按页跳转使用六张分页，并在最早优先时保留置顶和稳定时间排序", async () => {
    const rows = Array.from({ length: 7 }, (_, index) => ({
      id: String(index + 1), nickname: "小牛", content: "牛人加油",
      created_at: new Date("2026-08-27T12:00:00Z"), pinned_at: null,
    }));
    database.query.mockImplementation(async (sql: string) => (
      sql.includes("SELECT COUNT(*) AS count FROM niuren_notes")
        ? { rows: [{ count: "100" }] } : { rows }
    ));
    const result = await getNiurenNotes(undefined, "viewer", "oldest", "小牛", 12);
    expect(result.notes).toHaveLength(6);
    expect(result.count).toBe(100);
    expect(result.hasMore).toBe(true);
    const query = database.query.mock.calls.find(([sql]) => sql.includes("ORDER BY"));
    expect(query?.[0]).toContain("note.pinned_at DESC NULLS LAST, note.created_at ASC, note.id ASC");
    expect(query?.[0]).toContain("LIMIT $3 OFFSET $4");
    expect(query?.[1]).toEqual(["%小牛%", "viewer", 7, 66]);
    expect(validNiurenNoteCursor(result.nextCursor!, "oldest")).toBe(true);
  });

  it("最早优先的游标按更晚时间继续读取，并允许跨出置顶区域", async () => {
    database.query.mockResolvedValue({ rows: [] });
    await getNiurenNotes("p:1787911200000:1787832000000:20", undefined, "oldest");
    const query = database.query.mock.calls.find(([sql]) => sql.includes("ORDER BY"));
    expect(query?.[0]).toContain("note.pinned_at < $2::timestamptz");
    expect(query?.[0]).toContain("(note.created_at, note.id) > ($3::timestamptz, $4::bigint)");
    expect(validNiurenNoteCursor("20", "oldest")).toBe(false);
  });

  it("按点赞数、时间和 ID 稳定排序并生成复合游标", async () => {
    const createdAt = new Date("2026-08-27T12:00:00.000Z");
    const rows = Array.from({ length: 21 }, (_, index) => ({
      id: String(index + 1),
      nickname: `访客${index + 1}`,
      content: "牛人加油",
      status: "approved",
      created_at: createdAt,
      reviewed_at: null,
      pinned_at: null,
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
    expect(result.nextCursor).toBe(`u:7:${createdAt.getTime()}:20`);
    const notesQuery = database.query.mock.calls.find(([sql]) => sql.includes("ORDER BY"));
    expect(notesQuery?.[0]).toContain(
      "ORDER BY note.pinned_at DESC NULLS LAST, note.like_count DESC, note.created_at DESC, note.id DESC",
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
      "AND note.pinned_at IS NULL",
    );
    expect(notesQuery?.[1]).toEqual([
      false,
      null,
      7,
      new Date(timestamp),
      "20",
      "d".repeat(64),
      21,
    ]);
    expect(validNiurenNoteCursor(cursor, "liked")).toBe(true);
    expect(validNiurenNoteCursor(`u:${cursor}`, "liked")).toBe(true);
    expect(validNiurenNoteCursor("7:not-a-date:20", "liked")).toBe(false);
    expect(validNiurenNoteCursor("20", "recent")).toBe(true);
  });

  it("按昵称模糊搜索并转义 LIKE 通配符", async () => {
    database.query.mockImplementation(async (sql: string) => (
      sql.includes("SELECT COUNT(*) AS count FROM niuren_notes")
        ? { rows: [{ count: "1" }] }
        : { rows: [] }
    ));

    await getNiurenNotes(undefined, undefined, "recent", "访_%");

    const notesQuery = database.query.mock.calls.find(([sql]) => sql.includes("ORDER BY"));
    const countQuery = database.query.mock.calls.find(([sql]) => sql.includes("SELECT COUNT(*) AS count FROM niuren_notes"));
    expect(notesQuery?.[0]).toContain("note.nickname ILIKE $1 ESCAPE '\\'");
    expect(notesQuery?.[1]).toEqual(["%访\\_\\%%", 21]);
    expect(countQuery?.[0]).toContain("nickname ILIKE $1 ESCAPE '\\'");
    expect(countQuery?.[1]).toEqual(["%访\\_\\%%"]);
  });

  it("置顶游标先继续读取其余置顶内容，再读取普通便利贴", async () => {
    const pinnedAt = new Date("2026-08-28T10:00:00.000Z");
    const createdAt = new Date("2026-08-27T12:00:00.000Z");
    const cursor = `p:${pinnedAt.getTime()}:7:${createdAt.getTime()}:20`;
    database.query.mockImplementation(async (sql: string) => (
      sql.includes("SELECT COUNT(*) AS count FROM niuren_notes")
        ? { rows: [{ count: "21" }] }
        : { rows: [] }
    ));

    await getNiurenNotes(cursor, undefined, "liked");

    const notesQuery = database.query.mock.calls.find(([sql]) => sql.includes("ORDER BY"));
    expect(notesQuery?.[0]).toContain("note.pinned_at IS NULL");
    expect(notesQuery?.[0]).toContain("(note.pinned_at, note.like_count, note.created_at, note.id)");
    expect(notesQuery?.[1]).toEqual([true, pinnedAt, 7, createdAt, "20", 21]);
  });
});

describe("便利贴置顶", () => {
  beforeEach(() => {
    database.query.mockReset();
    vi.stubEnv("NIUREN_NOTES_ENABLED", "true");
  });

  afterEach(() => vi.unstubAllEnvs());

  it("允许多张已通过便利贴分别记录置顶时间", async () => {
    const pinnedAt = new Date("2026-08-28T10:00:00.000Z");
    database.query.mockResolvedValue({ rowCount: 1, rows: [{ pinned_at: pinnedAt }] });

    await expect(setNiurenNotePinned("42", true)).resolves.toEqual({
      pinnedAt: pinnedAt.toISOString(),
    });
    await expect(setNiurenNotePinned("43", true)).resolves.toEqual({
      pinnedAt: pinnedAt.toISOString(),
    });

    expect(database.query).toHaveBeenCalledTimes(2);
    expect(database.query.mock.calls[0]?.[0]).toContain("WHERE id = $1 AND status = 'approved'");
    expect(database.query.mock.calls[0]?.[1]).toEqual(["42", true]);
    expect(database.query.mock.calls[1]?.[1]).toEqual(["43", true]);
  });

  it("取消置顶返回空置顶时间", async () => {
    database.query.mockResolvedValue({ rowCount: 1, rows: [{ pinned_at: null }] });
    await expect(setNiurenNotePinned("42", false)).resolves.toEqual({ pinnedAt: null });
  });
});
