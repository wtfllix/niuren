import "server-only";
import type { PoolClient, QueryResultRow } from "pg";
import { commentAdminConfigured } from "@/lib/comment-admin";
import { databaseConfigured, getDatabasePool } from "@/lib/database";
import type { CommentStatus } from "@/lib/comment-types";
import type { AdminNiurenNote, NiurenNote } from "@/lib/niuren-note-types";

type NiurenNoteRow = QueryResultRow & {
  id: string | number;
  nickname: string;
  content: string;
  status: CommentStatus;
  created_at: Date;
  reviewed_at: Date | null;
};

export const NIUREN_NOTE_PAGE_SIZE = 20;
const DAILY_DEVICE_LIMIT = 3;
const ADMIN_NOTE_LIMIT = 200;

export class NiurenNoteRateLimitError extends Error {}
export class DuplicateNiurenNoteError extends Error {}

export function niurenNotesEnabled() {
  return process.env.NIUREN_NOTES_ENABLED === "true"
    && databaseConfigured()
    && commentAdminConfigured();
}

function toNiurenNote(row: NiurenNoteRow): NiurenNote {
  return {
    id: String(row.id),
    nickname: row.nickname,
    content: row.content,
    createdAt: row.created_at.toISOString(),
  };
}

export async function getNiurenNotes(cursor?: string) {
  const pool = niurenNotesEnabled() ? getDatabasePool() : null;
  if (!pool) {
    return { notes: [] as NiurenNote[], count: 0, nextCursor: null, hasMore: false };
  }

  const values: Array<string | number> = [];
  const cursorClause = cursor
    ? "WHERE (created_at, id) < (SELECT created_at, id FROM niuren_notes WHERE id = $1)"
    : "";
  if (cursor) values.push(cursor);
  values.push(NIUREN_NOTE_PAGE_SIZE + 1);
  const limitParameter = `$${values.length}`;

  const [notesResult, countResult] = await Promise.all([
    pool.query<NiurenNoteRow>(
      `SELECT id, nickname, content, status, created_at, reviewed_at
       FROM niuren_notes
       ${cursorClause}
       ${cursorClause ? "AND" : "WHERE"} status = 'approved'
       ORDER BY created_at DESC, id DESC
       LIMIT ${limitParameter}`,
      values,
    ),
    pool.query<{ count: string | number }>(
      "SELECT COUNT(*) AS count FROM niuren_notes WHERE status = 'approved'",
    ),
  ]);
  const hasMore = notesResult.rows.length > NIUREN_NOTE_PAGE_SIZE;
  const visibleRows = notesResult.rows.slice(0, NIUREN_NOTE_PAGE_SIZE);
  return {
    notes: visibleRows.map(toNiurenNote),
    count: Number(countResult.rows[0]?.count ?? 0),
    nextCursor: hasMore ? String(visibleRows.at(-1)?.id ?? "") : null,
    hasMore,
  };
}

async function checkSubmissionLimits(client: PoolClient, deviceHash: string, content: string) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 4))", [deviceHash]);
  const limitResult = await client.query<{ count: string | number }>(
    `SELECT COUNT(*) AS count
     FROM niuren_notes
     WHERE device_id_hash = $1 AND created_at >= NOW() - INTERVAL '24 hours'`,
    [deviceHash],
  );
  if (Number(limitResult.rows[0]?.count ?? 0) >= DAILY_DEVICE_LIMIT) {
    throw new NiurenNoteRateLimitError("今天已经贴了 3 张，明天再来写吧。");
  }

  const duplicateResult = await client.query(
    `SELECT 1
     FROM niuren_notes
     WHERE device_id_hash = $1
       AND content = $2
       AND created_at >= NOW() - INTERVAL '30 days'
     LIMIT 1`,
    [deviceHash, content],
  );
  if (duplicateResult.rowCount) throw new DuplicateNiurenNoteError("这张便利贴已经贴过了。");
}

export async function submitNiurenNote(deviceHash: string, nickname: string, content: string) {
  const pool = niurenNotesEnabled() ? getDatabasePool() : null;
  if (!pool) throw new Error("便利贴功能尚未启用。");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await checkSubmissionLimits(client, deviceHash, content);
    const result = await client.query<NiurenNoteRow>(
      `INSERT INTO niuren_notes (device_id_hash, nickname, content)
       VALUES ($1, $2, $3)
       RETURNING id, nickname, content, status, created_at, reviewed_at`,
      [deviceHash, nickname, content],
    );
    await client.query("COMMIT");
    return toNiurenNote(result.rows[0]);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function getNiurenNotesForReview(status: CommentStatus) {
  const pool = niurenNotesEnabled() ? getDatabasePool() : null;
  if (!pool) return [] as AdminNiurenNote[];
  const result = await pool.query<NiurenNoteRow>(
    `SELECT id, nickname, content, status, created_at, reviewed_at
     FROM niuren_notes
     WHERE status = $1
     ORDER BY created_at DESC, id DESC
     LIMIT $2`,
    [status, ADMIN_NOTE_LIMIT],
  );
  return result.rows.map((row) => ({
    ...toNiurenNote(row),
    status: row.status,
    reviewedAt: row.reviewed_at?.toISOString() ?? null,
  }));
}

export async function reviewNiurenNote(
  id: string,
  status: Exclude<CommentStatus, "pending">,
  reviewedBy: string,
) {
  const pool = niurenNotesEnabled() ? getDatabasePool() : null;
  if (!pool) throw new Error("便利贴功能尚未启用。");
  const result = await pool.query(
    `UPDATE niuren_notes
     SET status = $2, reviewed_at = NOW(), reviewed_by = $3
     WHERE id = $1`,
    [id, status, reviewedBy],
  );
  return Boolean(result.rowCount);
}
