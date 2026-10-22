import "server-only";
import { getDatabasePool } from "@/lib/database";
import { lockInteractionWrite } from "@/lib/interaction-guard";
import { grantEventStickerForApprovedComment } from "@/lib/event-sticker-server";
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
    await lockInteractionWrite(client);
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
    const approvedEventComments: Array<{ event_id: string; device_id_hash: string }> = [];
    if (eventIds.length) {
      const result = await client.query<{ event_id: string; device_id_hash: string }>(
        `UPDATE event_comments
         SET status = $2, reviewed_at = NOW(), reviewed_by = $3
         WHERE id = ANY($1::bigint[])
         RETURNING event_id, device_id_hash`,
        [eventIds, status, reviewedBy],
      );
      updated += result.rowCount ?? 0;
      if (status === "approved") approvedEventComments.push(...(result.rows ?? []));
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

    const grantedEventStickers = new Set<string>();
    for (const comment of approvedEventComments) {
      const key = `${comment.event_id}:${comment.device_id_hash}`;
      if (grantedEventStickers.has(key)) continue;
      grantedEventStickers.add(key);
      await grantEventStickerForApprovedComment(client, {
        eventId: comment.event_id,
        deviceHash: comment.device_id_hash,
      });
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
