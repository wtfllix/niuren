import "server-only";
import { lockInteractionWrite } from "@/lib/interaction-guard";
import type { PoolClient, QueryResultRow } from "pg";
import { commentAdminConfigured } from "@/lib/comment-admin";
import { databaseConfigured, getDatabasePool } from "@/lib/database";
import type { AdminComment, CommentStatus, PersonComment } from "@/lib/comment-types";

type CommentRow = QueryResultRow & {
  id: string | number;
  person_id: string;
  content: string;
  status: CommentStatus;
  created_at: Date;
  reviewed_at: Date | null;
};

export const PUBLIC_COMMENT_PAGE_SIZE = 10;
const PUBLIC_COMMENT_FEED_LIMIT = 50;
const ADMIN_COMMENT_LIMIT = 200;
const DAILY_DEVICE_LIMIT = 5;
const DAILY_PERSON_LIMIT = 2;

export class CommentRateLimitError extends Error {}
export class DuplicateCommentError extends Error {}

export function commentsEnabled() {
  return process.env.COMMENTS_ENABLED === "true" && databaseConfigured() && commentAdminConfigured();
}

function toPublicComment(row: CommentRow): PersonComment {
  return {
    id: String(row.id),
    content: row.content,
    createdAt: row.created_at.toISOString(),
  };
}

export async function getApprovedComments(personId: string, cursor?: string) {
  const pool = commentsEnabled() ? getDatabasePool() : null;
  if (!pool) {
    return {
      comments: [] as PersonComment[],
      count: 0,
      nextCursor: null,
      hasMore: false,
    };
  }

  const values: Array<string | number> = [personId];
  let cursorFilter = "";
  if (cursor) {
    values.push(cursor);
    cursorFilter = `AND (reviewed_at, id) < (
      SELECT reviewed_at, id
      FROM person_comments
      WHERE id = $2 AND person_id = $1 AND status = 'approved'
    )`;
  }
  values.push(PUBLIC_COMMENT_PAGE_SIZE + 1);
  const limitParameter = `$${values.length}`;

  const [commentsResult, countResult] = await Promise.all([
    pool.query<CommentRow>(
      `SELECT id, person_id, content, status, created_at, reviewed_at
       FROM person_comments
       WHERE person_id = $1 AND status = 'approved'
       ${cursorFilter}
       ORDER BY reviewed_at DESC, id DESC
       LIMIT ${limitParameter}`,
      values,
    ),
    pool.query<{ count: string | number }>(
      `SELECT COUNT(*) AS count
       FROM person_comments
       WHERE person_id = $1 AND status = 'approved'`,
      [personId],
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

export async function getApprovedCommentFeed() {
  const pool = commentsEnabled() ? getDatabasePool() : null;
  if (!pool) return [] as Array<PersonComment & { personId: string }>;
  const result = await pool.query<CommentRow>(
    `SELECT id, person_id, content, status, created_at, reviewed_at
     FROM person_comments
     WHERE status = 'approved'
     ORDER BY reviewed_at DESC, id DESC
     LIMIT $1`,
    [PUBLIC_COMMENT_FEED_LIMIT],
  );
  return result.rows.map((row) => ({
    ...toPublicComment(row),
    personId: row.person_id,
  }));
}

async function checkSubmissionLimits(
  client: PoolClient,
  personId: string,
  deviceHash: string,
  content: string,
) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 2))", [deviceHash]);
  const limitResult = await client.query<{ total_count: string | number; person_count: string | number }>(
    `SELECT
       COUNT(*) AS total_count,
       COUNT(*) FILTER (WHERE person_id = $2) AS person_count
     FROM person_comments
     WHERE device_id_hash = $1 AND created_at >= NOW() - INTERVAL '24 hours'`,
    [deviceHash, personId],
  );
  const limits = limitResult.rows[0];
  if (
    Number(limits?.total_count ?? 0) >= DAILY_DEVICE_LIMIT
    || Number(limits?.person_count ?? 0) >= DAILY_PERSON_LIMIT
  ) {
    throw new CommentRateLimitError("今天提交的留言有点多，请明天再来。");
  }

  const duplicateResult = await client.query(
    `SELECT 1
     FROM person_comments
     WHERE device_id_hash = $1
       AND person_id = $2
       AND content = $3
       AND created_at >= NOW() - INTERVAL '7 days'
     LIMIT 1`,
    [deviceHash, personId, content],
  );
  if (duplicateResult.rowCount) throw new DuplicateCommentError("这条留言已经提交过了。");
}

export async function submitComment(personId: string, deviceHash: string, content: string) {
  const pool = commentsEnabled() ? getDatabasePool() : null;
  if (!pool) throw new Error("留言功能尚未启用。");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await lockInteractionWrite(client, deviceHash);
    await checkSubmissionLimits(client, personId, deviceHash, content);
    const result = await client.query<CommentRow>(
      `INSERT INTO person_comments (person_id, device_id_hash, content)
       VALUES ($1, $2, $3)
       RETURNING id, person_id, content, status, created_at, reviewed_at`,
      [personId, deviceHash, content],
    );
    await client.query("COMMIT");
    return toPublicComment(result.rows[0]);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function getCommentsForReview(status: CommentStatus) {
  const pool = commentsEnabled() ? getDatabasePool() : null;
  if (!pool) return [] as Omit<AdminComment, "personName">[];
  const result = await pool.query<CommentRow>(
    `SELECT id, person_id, content, status, created_at, reviewed_at
     FROM person_comments
     WHERE status = $1
     ORDER BY created_at DESC, id DESC
     LIMIT $2`,
    [status, ADMIN_COMMENT_LIMIT],
  );
  return result.rows.map((row) => ({
    ...toPublicComment(row),
    personId: row.person_id,
    personName: "",
    status: row.status,
    reviewedAt: row.reviewed_at?.toISOString() ?? null,
  }));
}

export async function reviewComment(id: string, status: Exclude<CommentStatus, "pending">, reviewedBy: string) {
  const pool = commentsEnabled() ? getDatabasePool() : null;
  if (!pool) throw new Error("留言功能尚未启用。");
  const result = await pool.query(
    `UPDATE person_comments
     SET status = $2, reviewed_at = NOW(), reviewed_by = $3
     WHERE id = $1`,
    [id, status, reviewedBy],
  );
  return Boolean(result.rowCount);
}
