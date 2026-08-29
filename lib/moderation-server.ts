import "server-only";
import { getDatabasePool } from "@/lib/database";
import type {
  CommentStatus,
  ModerationReviewItem,
  ModerationSource,
} from "@/lib/comment-types";

export class ModerationItemsNotFoundError extends Error {}

export async function reviewModerationItems(
  items: ModerationReviewItem[],
  status: Exclude<CommentStatus, "pending">,
  reviewedBy: string,
) {
  const pool = getDatabasePool();
  if (!pool) throw new Error("留言审核数据库尚未配置。");

  const grouped = new Map<ModerationSource, string[]>([
    ["person", []],
    ["event", []],
    ["note", []],
  ]);
  items.forEach((item) => grouped.get(item.source)?.push(item.id));

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    let updated = 0;

    const personIds = grouped.get("person") ?? [];
    if (personIds.length) {
      const result = await client.query(
        `UPDATE person_comments
         SET status = $2, reviewed_at = NOW(), reviewed_by = $3
         WHERE id = ANY($1::bigint[])`,
        [personIds, status, reviewedBy],
      );
      updated += result.rowCount ?? 0;
    }

    const eventIds = grouped.get("event") ?? [];
    if (eventIds.length) {
      const result = await client.query(
        `UPDATE event_comments
         SET status = $2, reviewed_at = NOW(), reviewed_by = $3
         WHERE id = ANY($1::bigint[])`,
        [eventIds, status, reviewedBy],
      );
      updated += result.rowCount ?? 0;
    }

    const noteIds = grouped.get("note") ?? [];
    if (noteIds.length) {
      const result = await client.query(
        `UPDATE niuren_notes
         SET status = $2,
             reviewed_at = NOW(),
             reviewed_by = $3,
             pinned_at = CASE WHEN $2 = 'approved' THEN pinned_at ELSE NULL END
         WHERE id = ANY($1::bigint[])`,
        [noteIds, status, reviewedBy],
      );
      updated += result.rowCount ?? 0;
    }

    if (updated !== items.length) {
      throw new ModerationItemsNotFoundError("部分留言不存在，请刷新列表后重试。");
    }

    await client.query("COMMIT");
    return updated;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
