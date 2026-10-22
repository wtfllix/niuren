import "server-only";
import { lockInteractionWrite } from "@/lib/interaction-guard";
import type { AccountSession } from "@/lib/account-server";
import { awardInteractionPoints, lockRewardWallet, recordRewardSubmission } from "@/lib/interaction-reward-server";
import { FIRST_NOTE_REWARD_TARGET } from "@/lib/interaction-rewards";
import type { PoolClient, QueryResultRow } from "pg";
import { commentAdminConfigured } from "@/lib/comment-admin";
import { databaseConfigured, getDatabasePool } from "@/lib/database";
import type { CommentStatus } from "@/lib/comment-types";
import {
  NIUREN_NOTE_NICKNAME_MAX_LENGTH,
  NIUREN_NOTES_PER_PAGE,
  type AdminNiurenNote,
  type NiurenNote,
  type NiurenNoteSort,
} from "@/lib/niuren-note-types";

type NiurenNoteRow = QueryResultRow & {
  id: string | number;
  nickname: string;
  content: string;
  status: CommentStatus;
  created_at: Date;
  reviewed_at: Date | null;
  pinned_at?: Date | null;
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
    pinnedAt: row.pinned_at?.toISOString() ?? null,
    likeCount: Number(row.like_count ?? 0),
    likedByViewer: Boolean(row.liked_by_viewer),
  };
}

type RecentCursor = { pinnedAt: Date | null; createdAt: Date; id: string };
type LikedCursor = RecentCursor & { likeCount: number };

function validCursorDate(timestamp: number) {
  const date = new Date(timestamp);
  return Number.isSafeInteger(timestamp) && !Number.isNaN(date.valueOf()) ? date : null;
}

function parseRecentCursor(cursor: string): RecentCursor | null {
  const match = /^([pu]):(?:(\d{1,16}):)?(\d{1,16}):(\d{1,19})$/.exec(cursor);
  if (!match || (match[1] === "p" && !match[2]) || (match[1] === "u" && match[2])) return null;
  const pinnedAt = match[2] ? validCursorDate(Number(match[2])) : null;
  const createdAt = validCursorDate(Number(match[3]));
  if ((match[2] && !pinnedAt) || !createdAt) return null;
  return { pinnedAt, createdAt, id: match[4] };
}

function parseLikedCursor(cursor: string): LikedCursor | null {
  const legacyMatch = /^(\d{1,10}):(\d{1,16}):(\d{1,19})$/.exec(cursor);
  if (legacyMatch) {
    const likeCount = Number(legacyMatch[1]);
    const createdAt = validCursorDate(Number(legacyMatch[2]));
    if (!Number.isSafeInteger(likeCount) || !createdAt) return null;
    return { pinnedAt: null, likeCount, createdAt, id: legacyMatch[3] };
  }
  const match = /^([pu]):(?:(\d{1,16}):)?(\d{1,10}):(\d{1,16}):(\d{1,19})$/.exec(cursor);
  if (!match) return null;
  if ((match[1] === "p" && !match[2]) || (match[1] === "u" && match[2])) return null;
  const pinnedAt = match[2] ? validCursorDate(Number(match[2])) : null;
  const likeCount = Number(match[3]);
  const createdAt = validCursorDate(Number(match[4]));
  if ((match[2] && !pinnedAt) || !Number.isSafeInteger(likeCount) || !createdAt) return null;
  return { pinnedAt, likeCount, createdAt, id: match[5] };
}

export function validNiurenNoteCursor(cursor: string, sort: NiurenNoteSort) {
  return sort === "liked"
    ? Boolean(parseLikedCursor(cursor))
    : (sort === "recent" && /^\d+$/.test(cursor)) || Boolean(parseRecentCursor(cursor));
}

function nextNiurenNoteCursor(row: NiurenNoteRow | undefined, sort: NiurenNoteSort) {
  if (!row) return null;
  const pinPrefix = row.pinned_at ? `p:${row.pinned_at.getTime()}:` : "u:";
  if (sort !== "liked") return `${pinPrefix}${row.created_at.getTime()}:${row.id}`;
  return `${pinPrefix}${Number(row.like_count ?? 0)}:${row.created_at.getTime()}:${row.id}`;
}

function nicknameSearchPattern(nickname: string) {
  const escapedNickname = nickname.replace(/[\\%_]/g, (character) => `\\${character}`);
  return `%${escapedNickname}%`;
}

export async function getNiurenNotes(
  cursor?: string,
  deviceHash?: string,
  sort: NiurenNoteSort = "recent",
  nickname?: string,
  page?: number,
) {
  if (page !== undefined && (!Number.isSafeInteger(page) || page < 1 || cursor)) {
    throw new Error("便利贴分页参数无效。");
  }
  const pageSize = page === undefined ? NIUREN_NOTE_PAGE_SIZE : NIUREN_NOTES_PER_PAGE;
  const pool = niurenNotesEnabled() ? getDatabasePool() : null;
  if (!pool) {
    return { notes: [] as NiurenNote[], count: 0, nextCursor: null, hasMore: false };
  }

  const nicknameFilter = nickname?.trim() ?? "";
  if (nicknameFilter.length > NIUREN_NOTE_NICKNAME_MAX_LENGTH) {
    throw new Error("昵称搜索条件过长。");
  }

  const values: Array<string | number | boolean | Date | null> = [];
  const filters: string[] = [];
  if (cursor) {
    if (sort === "liked") {
      const parsedCursor = parseLikedCursor(cursor);
      if (!parsedCursor) throw new Error("便利贴分页参数无效。");
      filters.push(
        `(
          ($1::boolean AND (
            note.pinned_at IS NULL
            OR (note.pinned_at, note.like_count, note.created_at, note.id)
              < ($2::timestamptz, $3::integer, $4::timestamptz, $5::bigint)
          ))
          OR (NOT $1::boolean
            AND note.pinned_at IS NULL
            AND (note.like_count, note.created_at, note.id)
              < ($3::integer, $4::timestamptz, $5::bigint))
        )`,
      );
      values.push(
        Boolean(parsedCursor.pinnedAt),
        parsedCursor.pinnedAt,
        parsedCursor.likeCount,
        parsedCursor.createdAt,
        parsedCursor.id,
      );
    } else if (sort === "oldest") {
      const parsedCursor = parseRecentCursor(cursor);
      if (!parsedCursor) throw new Error("便利贴分页参数无效。");
      filters.push(`(
        ($1::boolean AND (
          note.pinned_at IS NULL OR note.pinned_at < $2::timestamptz
          OR (note.pinned_at = $2::timestamptz
            AND (note.created_at, note.id) > ($3::timestamptz, $4::bigint))
        ))
        OR (NOT $1::boolean AND note.pinned_at IS NULL
          AND (note.created_at, note.id) > ($3::timestamptz, $4::bigint))
      )`);
      values.push(Boolean(parsedCursor.pinnedAt), parsedCursor.pinnedAt, parsedCursor.createdAt, parsedCursor.id);
    } else {
      if (/^\d+$/.test(cursor)) {
        filters.push(
          `note.pinned_at IS NULL
           AND (note.created_at, note.id)
             < (SELECT created_at, id FROM niuren_notes WHERE id = $1)`,
        );
        values.push(cursor);
      } else {
        const parsedCursor = parseRecentCursor(cursor);
        if (!parsedCursor) throw new Error("便利贴分页参数无效。");
        filters.push(
          `(
            ($1::boolean AND (
              note.pinned_at IS NULL
              OR (note.pinned_at, note.created_at, note.id)
                < ($2::timestamptz, $3::timestamptz, $4::bigint)
            ))
            OR (NOT $1::boolean
              AND note.pinned_at IS NULL
              AND (note.created_at, note.id) < ($3::timestamptz, $4::bigint))
          )`,
        );
        values.push(
          Boolean(parsedCursor.pinnedAt),
          parsedCursor.pinnedAt,
          parsedCursor.createdAt,
          parsedCursor.id,
        );
      }
    }
  }
  filters.push("note.status = 'approved'");
  if (nicknameFilter) {
    values.push(nicknameSearchPattern(nicknameFilter));
    filters.push(`note.nickname ILIKE $${values.length} ESCAPE '\\'`);
  }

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

  values.push(pageSize + 1);
  const limitParameter = `$${values.length}`;
  let offsetClause = "";
  if (page !== undefined) {
    values.push((page - 1) * pageSize);
    offsetClause = ` OFFSET $${values.length}`;
  }

  const orderBy = sort === "liked"
    ? "note.pinned_at DESC NULLS LAST, note.like_count DESC, note.created_at DESC, note.id DESC"
    : sort === "oldest"
      ? "note.pinned_at DESC NULLS LAST, note.created_at ASC, note.id ASC"
      : "note.pinned_at DESC NULLS LAST, note.created_at DESC, note.id DESC";
  const countValues: string[] = [];
  let countFilter = "status = 'approved'";
  if (nicknameFilter) {
    countValues.push(nicknameSearchPattern(nicknameFilter));
    countFilter += " AND nickname ILIKE $1 ESCAPE '\\'";
  }

  const [notesResult, countResult] = await Promise.all([
    pool.query<NiurenNoteRow>(
      `SELECT
         note.id,
         note.nickname,
         note.content,
         note.status,
         note.created_at,
         note.reviewed_at,
         note.pinned_at,
         COALESCE(note.like_count, 0) AS like_count,
         ${viewerLikeClause} AS liked_by_viewer
       FROM niuren_notes AS note
       WHERE ${filters.join(" AND ")}
       ORDER BY ${orderBy}
       LIMIT ${limitParameter}${offsetClause}`,
      values,
    ),
    pool.query<{ count: string | number }>(
      `SELECT COUNT(*) AS count FROM niuren_notes WHERE ${countFilter}`,
      countValues,
    ),
  ]);
  const hasMore = notesResult.rows.length > pageSize;
  const visibleRows = notesResult.rows.slice(0, pageSize);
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
    await lockInteractionWrite(client, deviceHash);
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

export async function submitNiurenNote(deviceHash: string, nickname: string, content: string, session?: AccountSession) {
  const pool = niurenNotesEnabled() ? getDatabasePool() : null;
  if (!pool) throw new Error("便利贴功能尚未启用。");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await lockInteractionWrite(client, deviceHash);
    const wallet = await lockRewardWallet(client, session ? { userId: session.user.id, sessionId: session.session.id } : undefined, deviceHash);
    await checkSubmissionLimits(client, deviceHash, content);
    const result = await client.query<NiurenNoteRow>(
      `INSERT INTO niuren_notes (device_id_hash, nickname, content)
       VALUES ($1, $2, $3)
       RETURNING id, nickname, content, status, created_at, reviewed_at, pinned_at`,
      [deviceHash, nickname, content],
    );
    const submissionId = await recordRewardSubmission(client, "niuren_note", null, String(result.rows[0].id), deviceHash, wallet);
    const reward = await awardInteractionPoints(client, wallet, "niuren_note", FIRST_NOTE_REWARD_TARGET, { submission_id: submissionId, target_id: FIRST_NOTE_REWARD_TARGET });
    await client.query("COMMIT");
    return { ...toNiurenNote(result.rows[0]), reward };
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
    `SELECT id, nickname, content, status, created_at, reviewed_at, pinned_at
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
     SET status = $2,
         reviewed_at = NOW(),
         reviewed_by = $3,
         pinned_at = CASE WHEN $2 = 'approved' THEN pinned_at ELSE NULL END
     WHERE id = $1`,
    [id, status, reviewedBy],
  );
  return Boolean(result.rowCount);
}

export async function setNiurenNotePinned(id: string, pinned: boolean) {
  const pool = niurenNotesEnabled() ? getDatabasePool() : null;
  if (!pool) throw new Error("便利贴功能尚未启用。");
  const result = await pool.query<{ pinned_at: Date | null }>(
    `UPDATE niuren_notes
     SET pinned_at = CASE WHEN $2::boolean THEN NOW() ELSE NULL END
     WHERE id = $1 AND status = 'approved'
     RETURNING pinned_at`,
    [id, pinned],
  );
  if (!result.rowCount) return null;
  return { pinnedAt: result.rows[0]?.pinned_at?.toISOString() ?? null };
}
