import { beforeEach, describe, expect, it, vi } from "vitest";

const database = vi.hoisted(() => ({
  connect: vi.fn(),
}));

vi.mock("@/lib/database", () => ({
  getDatabasePool: () => ({ connect: database.connect }),
}));

import {
  ModerationItemsNotFoundError,
  reviewModerationItems,
} from "@/lib/moderation-server";

function createClient({ missingNote = false }: { missingNote?: boolean } = {}) {
  const query = vi.fn(async (sql: string, parameters?: unknown[]) => {
    if (sql.includes("UPDATE person_comments")) {
      return { rowCount: Array.isArray(parameters?.[0]) ? parameters[0].length : 0 };
    }
    if (sql.includes("UPDATE niuren_notes")) {
      return {
        rowCount: missingNote ? 0 : Array.isArray(parameters?.[0]) ? parameters[0].length : 0,
      };
    }
    if (sql.includes("UPDATE event_comments")) {
      return { rowCount: Array.isArray(parameters?.[0]) ? parameters[0].length : 0 };
    }
    return { rowCount: null };
  });
  return { query, release: vi.fn() };
}

describe("批量留言审核事务", () => {
  beforeEach(() => database.connect.mockReset());

  it("在同一事务中更新嘉宾、行程留言和便利贴", async () => {
    const client = createClient();
    database.connect.mockResolvedValue(client);

    await expect(reviewModerationItems([
      { id: "11", source: "person" },
      { id: "31", source: "event" },
      { id: "21", source: "note" },
      { id: "22", source: "note" },
    ], "approved", "owner@niu123.net")).resolves.toBe(4);

    expect(client.query).toHaveBeenCalledWith("BEGIN");
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining("UPDATE person_comments"),
      [["11"], "approved", "owner@niu123.net"],
    );
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining("UPDATE event_comments"),
      [["31"], "approved", "owner@niu123.net"],
    );
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining("UPDATE niuren_notes"),
      [["21", "22"], "approved", "owner@niu123.net"],
    );
    expect(client.query).toHaveBeenCalledWith("COMMIT");
    expect(client.release).toHaveBeenCalledOnce();
  });

  it("任意内容不存在时整体回滚", async () => {
    const client = createClient({ missingNote: true });
    database.connect.mockResolvedValue(client);

    await expect(reviewModerationItems([
      { id: "11", source: "person" },
      { id: "404", source: "note" },
    ], "rejected", "owner@niu123.net")).rejects.toBeInstanceOf(ModerationItemsNotFoundError);

    expect(client.query).toHaveBeenCalledWith("ROLLBACK");
    expect(client.query).not.toHaveBeenCalledWith("COMMIT");
    expect(client.release).toHaveBeenCalledOnce();
  });
});
