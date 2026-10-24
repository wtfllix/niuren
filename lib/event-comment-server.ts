import "server-only";
import { lockInteractionWrite } from "@/lib/interaction-guard";
import type { PoolClient, QueryResultRow } from "pg";
import { commentsEnabled, CommentRateLimitError, DuplicateCommentError, PUBLIC_COMMENT_PAGE_SIZE } from "@/lib/comment-server";
import { getDatabasePool } from "@/lib/database";
import type { AdminEventComment, CommentStatus, CommentTimeOrder, PersonComment } from "@/lib/comment-types";
import type { AccountSession } from "@/lib/account-server";
import { awardInteractionPoints, lockRewardWallet, recordRewardSubmission } from "@/lib/interaction-reward-server";
import { grantEventStickerForApprovedComment } from "@/lib/event-sticker-server";

type EventCommentRow = QueryResultRow & {
  id: string | number;
  event_id: string;
  content: string;
  status: CommentStatus;
  created_at: Date;
  reviewed_at: Date | null;
};

const ADMIN_COMMENT_LIMIT = 200;
const DAILY_DEVICE_LIMIT = 5;
const DAILY_EVENT_LIMIT = 2;

function toPublicComment(row: EventCommentRow): PersonComment {
  return {
    id: String(row.id),
    content: row.content,
    createdAt: row.created_at.toISOString(),
  };
}

export async function getApprovedEventComments(eventId: string, cursor?: string, order: CommentTimeOrder = "desc") {
  const pool = commentsEnabled() ? getDatabasePool() : null;
  if (!pool) return { comments: [] as PersonComment[], count: 0, nextCursor: null, hasMore: false };

  const values: Array<string | number> = [eventId];
  const direction = order === "asc" ? "ASC" : "DESC";
  const comparison = order === "asc" ? ">" : "<";
  let cursorFilter = "";
  if (cursor) {
    values.push(cursor);
    cursorFilter = `AND (created_at, id) ${comparison} (
      SELECT created_at, id FROM event_comments
      WHERE id = $2 AND event_id = $1 AND status = 'approved'
    )`;
  }
  values.push(PUBLIC_COMMENT_PAGE_SIZE + 1);
  const [commentsResult, countResult] = await Promise.all([
    pool.query<EventCommentRow>(
      `SELECT id, event_id, content, status, created_at, reviewed_at
       FROM event_comments
       WHERE event_id = $1 AND status = 'approved'
       ${cursorFilter}
       ORDER BY created_at ${direction}, id ${direction}
       LIMIT $${values.length}`,
      values,
    ),
    pool.query<{ count: string | number }>(
      `SELECT COUNT(*) AS count FROM event_comments
       WHERE event_id = $1 AND status = 'approved'`,
      [eventId],
    ),
  ]);
  const hasMore = commentsResult.rows.length > PUBLIC_COMMENT_PAGE_SIZE;
  const visibleRows = commentsResult.rows.slice(0, PUBLIC_COMMENT_PAGE_SIZE);
  return {
    comments: visibleRows.map(toPublicComment),
    count: Number(countResult.rows[0]?.count ?? 0),
    nextCursor: hasMore ? String(visibleRows.at(-1)?.id ?? "") : null,
    hasMore,
  };
}

async function checkSubmissionLimits(client: PoolClient, eventId: string, deviceHash: string, content: string) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 3))", [deviceHash]);
  const result = await client.query<{ total_count: string | number; event_count: string | number }>(
    `SELECT COUNT(*) AS total_count,
       COUNT(*) FILTER (WHERE event_id = $2) AS event_count
     FROM event_comments
     WHERE device_id_hash = $1 AND created_at >= NOW() - INTERVAL '24 hours'`,
    [deviceHash, eventId],
  );
  if (
    Number(result.rows[0]?.total_count ?? 0) >= DAILY_DEVICE_LIMIT
    || Number(result.rows[0]?.event_count ?? 0) >= DAILY_EVENT_LIMIT
  ) throw new CommentRateLimitError("今天提交的留言有点多，请明天再来。");

  const duplicate = await client.query(
    `SELECT 1 FROM event_comments
     WHERE device_id_hash = $1 AND event_id = $2 AND content = $3
       AND created_at >= NOW() - INTERVAL '7 days'
     LIMIT 1`,
    [deviceHash, eventId, content],
  );
  if (duplicate.rowCount) throw new DuplicateCommentError("这条留言已经提交过了。");
}

export async function submitEventComment(eventId: string, deviceHash: string, content: string, session?: AccountSession) {
  const pool = commentsEnabled() ? getDatabasePool() : null;
  if (!pool) throw new Error("留言功能尚未启用。");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await lockInteractionWrite(client, deviceHash);
    const wallet = await lockRewardWallet(client, session ? { userId: session.user.id, sessionId: session.session.id } : undefined, deviceHash);
    await checkSubmissionLimits(client, eventId, deviceHash, content);
    const result = await client.query<EventCommentRow>(
      `INSERT INTO event_comments (event_id, device_id_hash, content)
       VALUES ($1, $2, $3)
       RETURNING id, event_id, content, status, created_at, reviewed_at`,
      [eventId, deviceHash, content],
    );
    const submissionId = await recordRewardSubmission(client, "event_comment", eventId, String(result.rows[0].id), deviceHash, wallet);
    const reward = await awardInteractionPoints(client, wallet, "event_comment", eventId, { activity_id: eventId, submission_id: submissionId });
    await client.query("COMMIT");
    return { ...toPublicComment(result.rows[0]), reward };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function getEventCommentsForReview(status: CommentStatus) {
  const pool = commentsEnabled() ? getDatabasePool() : null;
  if (!pool) return [] as AdminEventComment[];
  const result = await pool.query<EventCommentRow>(
    `SELECT id, event_id, content, status, created_at, reviewed_at
     FROM event_comments WHERE status = $1
     ORDER BY created_at DESC, id DESC LIMIT $2`,
    [status, ADMIN_COMMENT_LIMIT],
  );
  return result.rows.map((row) => ({
    ...toPublicComment(row),
    eventId: row.event_id,
    status: row.status,
    reviewedAt: row.reviewed_at?.toISOString() ?? null,
  }));
}

export async function reviewEventComment(id: string, status: Exclude<CommentStatus, "pending">, reviewedBy: string) {
  const pool = commentsEnabled() ? getDatabasePool() : null;
  if (!pool) throw new Error("留言功能尚未启用。");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await lockInteractionWrite(client);
    const result = await client.query<{ event_id: string; device_id_hash: string }>(
      `UPDATE event_comments SET status = $2, reviewed_at = NOW(), reviewed_by = $3
       WHERE id = $1
       RETURNING event_id, device_id_hash`,
      [id, status, reviewedBy],
    );
    if (!result.rowCount) {
      await client.query("ROLLBACK");
      return false;
    }
    if (status === "approved") {
      await grantEventStickerForApprovedComment(client, {
        eventId: result.rows[0].event_id,
        deviceHash: result.rows[0].device_id_hash,
      });
    }
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
