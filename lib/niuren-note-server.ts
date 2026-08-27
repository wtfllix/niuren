import "server-only";
import type { PoolClient, QueryResultRow } from "pg";
import { commentAdminConfigured } from "@/lib/comment-admin";
import { databaseConfigured, getDatabasePool } from "@/lib/database";
import type { CommentStatus } from "@/lib/comment-types";
import type { AdminNiurenNote, NiurenNote, NiurenNoteSort } from "@/lib/niuren-note-types";

type NiurenNoteRow = QueryResultRow & {
  id: string | number;
  nickname: string;
  content: string;
  status: CommentStatus;
  created_at: Date;
  reviewed_at: Date | null;
  like_count?: string | number;
  liked_by_viewer?: boolean;
};

export const NIUREN_NOTE_PAGE_SIZE = 20;
const DAILY_DEVICE_LIMIT = 3;
const ADMIN_NOTE_LIMIT = 200;

export class NiurenNoteRateLimitError extends Error {}
export class DuplicateNiurenNoteError extends Error {}
export class NiurenNoteNotFoundError extends Error {}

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
    likeCount: Number(row.like_count ?? 0),
    likedByViewer: Boolean(row.liked_by_viewer),
  };
}

type LikedCursor = { likeCount: number; createdAt: Date; id: string };

function parseLikedCursor(cursor: string): LikedCursor | null {
  const match = /^(\d{1,10}):(\d{1,16}):(\d{1,19})$/.exec(cursor);
  if (!match) return null;
  const likeCount = Number(match[1]);
  const timestamp = Number(match[2]);
  const createdAt = new Date(timestamp);
  if (!Number.isSafeInteger(likeCount) || !Number.isSafeInteger(timestamp) || Number.isNaN(createdAt.valueOf())) {
    return null;
  }
  return { likeCount, createdAt, id: match[3] };
}

export function validNiurenNoteCursor(cursor: string, sort: NiurenNoteSort) {
  return sort === "recent" ? /^\d+$/.test(cursor) : Boolean(parseLikedCursor(cursor));
}

function nextNiurenNoteCursor(row: NiurenNoteRow | undefined, sort: NiurenNoteSort) {
  if (!row) return null;
  if (sort === "recent") return String(row.id);
  return `${Number(row.like_count ?? 0)}:${row.created_at.getTime()}:${row.id}`;
}

export async function getNiurenNotes(
  cursor?: string,
  deviceHash?: string,
  sort: NiurenNoteSort = "recent",
) {
  const pool = niurenNotesEnabled() ? getDatabasePool() : null;
  if (!pool) {
    return { notes: [] as NiurenNote[], count: 0, nextCursor: null, hasMore: false };
  }

  const values: Array<string | number | Date> = [];
  const filters: string[] = [];
  if (cursor) {
    if (sort === "liked") {
      const parsedCursor = parseLikedCursor(cursor);
      if (!parsedCursor) throw new Error("便利贴分页参数无效。");
      filters.push(
        "(note.like_count, note.created_at, note.id) < ($1::integer, $2::timestamptz, $3::bigint)",
      );
      values.push(parsedCursor.likeCount, parsedCursor.createdAt, parsedCursor.id);
    } else {
      filters.push("(note.created_at, note.id) < (SELECT created_at, id FROM niuren_notes WHERE id = $1)");
      values.push(cursor);
    }
  }
  filters.push("note.status = 'approved'");

  let viewerLikeClause = "FALSE";
  if (deviceHash) {
    values.push(deviceHash);
    viewerLikeClause = `EXISTS (
      SELECT 1
      FROM niuren_note_likes AS note_like
      WHERE note_like.note_id = note.id
        AND note_like.device_id_hash = $${values.length}
    )`;
  }

  values.push(NIUREN_NOTE_PAGE_SIZE + 1);
  const limitParameter = `$${values.length}`;

  const orderBy = sort === "liked"
    ? "note.like_count DESC, note.created_at DESC, note.id DESC"
    : "note.created_at DESC, note.id DESC";

  const [notesResult, countResult] = await Promise.all([
    pool.query<NiurenNoteRow>(
      `SELECT
         note.id,
         note.nickname,
         note.content,
         note.status,
         note.created_at,
         note.reviewed_at,
         COALESCE(note.like_count, 0) AS like_count,
         ${viewerLikeClause} AS liked_by_viewer
       FROM niuren_notes AS note
       WHERE ${filters.join(" AND ")}
       ORDER BY ${orderBy}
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
    nextCursor: hasMore ? nextNiurenNoteCursor(visibleRows.at(-1), sort) : null,
    hasMore,
  };
}

export async function setNiurenNoteLike(noteId: string, deviceHash: string, liked: boolean) {
  const pool = niurenNotesEnabled() ? getDatabasePool() : null;
  if (!pool) throw new Error("便利贴功能尚未启用。");

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [noteId]);
    const noteResult = await client.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM niuren_notes WHERE id = $1 AND status = 'approved'
       ) AS exists`,
      [noteId],
    );
    if (!noteResult.rows[0]?.exists) {
      throw new NiurenNoteNotFoundError("没有找到这张便利贴。");
    }

    if (liked) {
      await client.query(
        `INSERT INTO niuren_note_likes (note_id, device_id_hash)
         VALUES ($1, $2)
         ON CONFLICT (note_id, device_id_hash) DO NOTHING`,
        [noteId, deviceHash],
      );
    } else {
      await client.query(
        "DELETE FROM niuren_note_likes WHERE note_id = $1 AND device_id_hash = $2",
        [noteId, deviceHash],
      );
    }

    const countResult = await client.query<{ count: string | number }>(
      "SELECT COUNT(*) AS count FROM niuren_note_likes WHERE note_id = $1",
      [noteId],
    );
    const likeCount = Number(countResult.rows[0]?.count ?? 0);
    await client.query(
      "UPDATE niuren_notes SET like_count = $2 WHERE id = $1",
      [noteId, likeCount],
    );
    await client.query("COMMIT");
    return { likeCount, liked };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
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
