import "server-only";
import { randomUUID } from "node:crypto";
import type { Client, Pool, QueryResultRow } from "pg";
import { getDatabasePool } from "@/lib/database";
import { isValidCinemaCoverUrl } from "./cover-url";
import {
  CINEMA_GAME_PAGE_SIZE,
  CINEMA_HOME_RECENT_LIMIT,
  CINEMA_MANAGE_PAGE_SIZE,
  type CinemaClip,
  type CinemaClipSort,
  type CinemaClipStatus,
  type CinemaGame,
  type CinemaGameSort,
  type CinemaPagedResult,
  type CinemaPlatform,
  type CinemaPublicClip,
  type CinemaPublicGame,
  type CinemaSubmission,
  type CinemaSubmissionStatus,
} from "./types";
import { normalizeSavedCinemaVideo } from "./video-link";

export type QueryExecutor = Pick<Pool | Client, "query">;

export class CinemaError extends Error {
  constructor(
    message: string,
    public status = 400,
    public details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "CinemaError";
  }
}

function resolveDb(db?: QueryExecutor): QueryExecutor {
  if (db) return db;
  const pool = getDatabasePool();
  if (!pool) throw new CinemaError("数据库尚未配置，放映厅服务暂不可用。", 503);
  return pool;
}

function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function toNullableIso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return toIso(value);
}

function toNullableDate(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  return String(value).slice(0, 10);
}

function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, "\\$&");
}

function mapGameRow(row: QueryResultRow): CinemaGame {
  return {
    id: String(row.id),
    name: String(row.name),
    slug: String(row.slug),
    coverUrl: row.cover_url ? String(row.cover_url) : null,
    description: row.description ? String(row.description) : null,
    sortOrder: Number(row.sort_order),
    isVisible: Boolean(row.is_visible),
    publishedClipCount: Number(row.published_clip_count ?? 0),
    totalClipCount: row.total_clip_count !== undefined ? Number(row.total_clip_count) : undefined,
    latestPublishedAt: toNullableIso(row.latest_published_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapPublicGameRow(row: QueryResultRow): CinemaPublicGame {
  return {
    id: String(row.id),
    name: String(row.name),
    slug: String(row.slug),
    coverUrl: row.cover_url ? String(row.cover_url) : null,
    description: row.description ? String(row.description) : null,
    sortOrder: Number(row.sort_order),
    publishedClipCount: Number(row.published_clip_count ?? 0),
    latestPublishedAt: toNullableIso(row.latest_published_at),
  };
}

function mapClipRow(row: QueryResultRow): CinemaClip {
  return {
    id: String(row.id),
    gameId: String(row.game_id),
    gameName: String(row.game_name),
    gameSlug: String(row.game_slug),
    title: String(row.title),
    platform: String(row.platform) as CinemaPlatform,
    externalId: String(row.external_id),
    part: Number(row.part),
    sourceUrl: String(row.source_url),
    coverUrl: row.cover_url ? String(row.cover_url) : null,
    author: String(row.author ?? ""),
    durationSeconds: row.duration_seconds === null || row.duration_seconds === undefined ? null : Number(row.duration_seconds),
    liveDate: toNullableDate(row.live_date),
    sourcePublishedAt: toNullableIso(row.source_published_at),
    publishedAt: toNullableIso(row.published_at),
    description: row.description ? String(row.description) : null,
    status: String(row.status) as CinemaClipStatus,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapPublicClipRow(row: QueryResultRow): CinemaPublicClip {
  return {
    id: String(row.id),
    gameId: String(row.game_id),
    gameName: String(row.game_name),
    gameSlug: String(row.game_slug),
    title: String(row.title),
    platform: String(row.platform) as CinemaPlatform,
    externalId: String(row.external_id),
    part: Number(row.part),
    sourceUrl: String(row.source_url),
    coverUrl: row.cover_url ? String(row.cover_url) : null,
    author: String(row.author ?? ""),
    durationSeconds: row.duration_seconds === null || row.duration_seconds === undefined ? null : Number(row.duration_seconds),
    liveDate: toNullableDate(row.live_date),
    sourcePublishedAt: toNullableIso(row.source_published_at),
    publishedAt: toIso(row.published_at),
    description: row.description ? String(row.description) : null,
  };
}

function mapSubmissionRow(row: QueryResultRow): CinemaSubmission {
  return {
    id: String(row.id),
    gameName: String(row.game_name),
    platform: String(row.platform) as CinemaPlatform,
    externalId: String(row.external_id),
    part: Number(row.part),
    sourceUrl: String(row.source_url),
    status: String(row.status) as CinemaSubmissionStatus,
    reviewedBy: row.reviewed_by ? String(row.reviewed_by) : null,
    reviewedAt: toNullableIso(row.reviewed_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function publicGameOrderBy(sort: CinemaGameSort): string {
  switch (sort) {
    case "latest":
      return "latest_published_at DESC NULLS LAST, g.sort_order ASC, g.created_at DESC, g.id ASC";
    case "count":
      return "published_clip_count DESC, g.sort_order ASC, g.created_at DESC, g.id ASC";
    case "default":
    default:
      return "g.sort_order ASC, g.created_at DESC, g.id ASC";
  }
}

function clipOrderBy(sort: CinemaClipSort): string {
  switch (sort) {
    case "oldest":
      return "c.published_at ASC NULLS LAST, c.created_at ASC, c.id ASC";
    case "live_date":
      return "c.live_date DESC NULLS LAST, c.published_at DESC NULLS LAST, c.id DESC";
    case "source_published":
      return "c.source_published_at DESC NULLS LAST, c.published_at DESC NULLS LAST, c.id DESC";
    case "latest":
    default:
      return "c.published_at DESC NULLS LAST, c.created_at DESC, c.id DESC";
  }
}

// ============================================================================
// Public read-only queries (strictly enforcing published + visible + non-empty)
// ============================================================================

export async function listPublicCinemaGames(
  options: { sort?: CinemaGameSort; query?: string } = {},
  db?: QueryExecutor,
): Promise<CinemaPublicGame[]> {
  const executor = resolveDb(db);
  const sort = options.sort ?? "default";
  const trimmed = options.query?.trim() ?? "";
  const params: unknown[] = [];
  let searchFilter = "";
  if (trimmed) {
    params.push(`%${escapeLikePattern(trimmed)}%`);
    searchFilter = `AND g.name ILIKE $${params.length} ESCAPE '\\'`;
  }

  const result = await executor.query(
    `SELECT
       g.id, g.name, g.slug, g.cover_url, g.description, g.sort_order,
       COUNT(c.id)::int AS published_clip_count,
       MAX(c.published_at) AS latest_published_at
     FROM cinema_games g
     JOIN cinema_clips c ON c.game_id = g.id AND c.status = 'published'
     WHERE g.is_visible = TRUE
       ${searchFilter}
     GROUP BY g.id
     HAVING COUNT(c.id) > 0
     ORDER BY ${publicGameOrderBy(sort)}`,
    params,
  );
  return result.rows.map(mapPublicGameRow);
}

export async function getPublicCinemaGameBySlug(
  slug: string,
  db?: QueryExecutor,
): Promise<CinemaPublicGame | null> {
  const executor = resolveDb(db);
  const result = await executor.query(
    `SELECT
       g.id, g.name, g.slug, g.cover_url, g.description, g.sort_order,
       COUNT(c.id)::int AS published_clip_count,
       MAX(c.published_at) AS latest_published_at
     FROM cinema_games g
     JOIN cinema_clips c ON c.game_id = g.id AND c.status = 'published'
     WHERE g.slug = $1
       AND g.is_visible = TRUE
     GROUP BY g.id
     HAVING COUNT(c.id) > 0`,
    [slug],
  );
  return result.rows[0] ? mapPublicGameRow(result.rows[0]) : null;
}

export async function listPublicRecentClips(
  limit = CINEMA_HOME_RECENT_LIMIT,
  db?: QueryExecutor,
): Promise<CinemaPublicClip[]> {
  const executor = resolveDb(db);
  const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 50);
  const result = await executor.query(
    `SELECT
       c.id, c.game_id, g.name AS game_name, g.slug AS game_slug,
       c.title, c.platform, c.external_id, c.part, c.source_url,
       c.cover_url, c.author, c.duration_seconds, c.live_date,
       c.source_published_at, c.published_at, c.description
     FROM cinema_clips c
     JOIN cinema_games g ON g.id = c.game_id
     WHERE c.status = 'published'
       AND g.is_visible = TRUE
     ORDER BY c.published_at DESC, c.created_at DESC, c.id DESC
     LIMIT $1`,
    [safeLimit],
  );
  return result.rows.map(mapPublicClipRow);
}

export async function listPublicCinemaClips(
  options: {
    gameId?: string;
    query?: string;
    sort?: CinemaClipSort;
    page?: number;
    pageSize?: number;
  } = {},
  db?: QueryExecutor,
): Promise<CinemaPagedResult<CinemaPublicClip>> {
  const executor = resolveDb(db);
  const pageSize = Math.min(Math.max(1, Math.floor(options.pageSize ?? CINEMA_GAME_PAGE_SIZE)), 48);
  const requestedPage = Math.max(1, Math.floor(options.page ?? 1));
  const sort = options.sort ?? "latest";

  const conditions = ["c.status = 'published'", "g.is_visible = TRUE"];
  const params: unknown[] = [];

  if (options.gameId) {
    params.push(options.gameId);
    conditions.push(`c.game_id = $${params.length}`);
  }

  const trimmed = options.query?.trim() ?? "";
  if (trimmed) {
    params.push(`%${escapeLikePattern(trimmed)}%`);
    const p = `$${params.length}`;
    conditions.push(`(c.title ILIKE ${p} ESCAPE '\\' OR c.author ILIKE ${p} ESCAPE '\\')`);
  }

  const whereClause = `WHERE ${conditions.join(" AND ")}`;

  const countResult = await executor.query(
    `SELECT COUNT(*)::int AS total
     FROM cinema_clips c
     JOIN cinema_games g ON g.id = c.game_id
     ${whereClause}`,
    params,
  );
  const total = Number(countResult.rows[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const offset = (page - 1) * pageSize;

  const listParams = [...params, pageSize, offset];
  const listResult = await executor.query(
    `SELECT
       c.id, c.game_id, g.name AS game_name, g.slug AS game_slug,
       c.title, c.platform, c.external_id, c.part, c.source_url,
       c.cover_url, c.author, c.duration_seconds, c.live_date,
       c.source_published_at, c.published_at, c.description
     FROM cinema_clips c
     JOIN cinema_games g ON g.id = c.game_id
     ${whereClause}
     ORDER BY ${clipOrderBy(sort)}
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    listParams,
  );

  return {
    items: listResult.rows.map(mapPublicClipRow),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export type CreateCinemaSubmissionInput = {
  gameName: string;
  sourceUrl: string;
  submitterHash: string;
};

export async function createCinemaSubmission(
  input: CreateCinemaSubmissionInput,
  db?: QueryExecutor,
): Promise<CinemaSubmission> {
  const executor = resolveDb(db);
  const gameName = input.gameName.trim();
  if (!gameName || gameName.length > 80) {
    throw new CinemaError("游戏名称长度需在 1 到 80 字符之间。", 400);
  }
  if (!/^[a-f0-9]{64}$/.test(input.submitterHash)) {
    throw new CinemaError("投稿身份无效。", 400);
  }
  const video = normalizeSavedCinemaVideo(input.sourceUrl);
  const recent = await executor.query(
    `SELECT COUNT(*)::int AS count
     FROM cinema_submissions
     WHERE submitter_hash = $1
       AND created_at >= NOW() - INTERVAL '24 hours'`,
    [input.submitterHash],
  );
  if (Number(recent.rows[0]?.count ?? 0) >= 5) {
    throw new CinemaError("今天提交的切片投稿已达上限，请明天再来。", 429);
  }

  const id = randomUUID();
  try {
    const result = await executor.query(
      `INSERT INTO cinema_submissions (
         id, game_name, platform, external_id, part, source_url, submitter_hash
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, game_name, platform, external_id, part, source_url,
                 status, reviewed_by, reviewed_at, created_at, updated_at`,
      [id, gameName, video.platform, video.externalId, video.part, video.sourceUrl, input.submitterHash],
    );
    return mapSubmissionRow(result.rows[0]);
  } catch (error) {
    if ((error as { code?: string }).code === "23505") {
      throw new CinemaError("这个视频已经提交过，管理员处理前无需重复投稿。", 409);
    }
    throw error;
  }
}

export async function listManageCinemaSubmissions(
  options: { status?: CinemaSubmissionStatus | "all"; limit?: number } = {},
  db?: QueryExecutor,
): Promise<CinemaSubmission[]> {
  const executor = resolveDb(db);
  const status = options.status ?? "pending";
  const limit = Math.min(Math.max(1, Math.floor(options.limit ?? 100)), 200);
  const params: unknown[] = [];
  let statusFilter = "";
  if (status !== "all") {
    params.push(status);
    statusFilter = `WHERE status = $${params.length}`;
  }
  params.push(limit);
  const result = await executor.query(
    `SELECT id, game_name, platform, external_id, part, source_url,
            status, reviewed_by, reviewed_at, created_at, updated_at
     FROM cinema_submissions
     ${statusFilter}
     ORDER BY created_at DESC, id DESC
     LIMIT $${params.length}`,
    params,
  );
  return result.rows.map(mapSubmissionRow);
}

export async function reviewCinemaSubmission(
  id: string,
  status: Exclude<CinemaSubmissionStatus, "pending">,
  reviewedBy: string,
  db?: QueryExecutor,
): Promise<CinemaSubmission> {
  const executor = resolveDb(db);
  if (!["reviewed", "rejected"].includes(status)) {
    throw new CinemaError("投稿审核状态无效。", 400);
  }
  const result = await executor.query(
    `UPDATE cinema_submissions
     SET status = $2, reviewed_by = $3, reviewed_at = NOW(), updated_at = NOW()
     WHERE id = $1
     RETURNING id, game_name, platform, external_id, part, source_url,
               status, reviewed_by, reviewed_at, created_at, updated_at`,
    [id, status, reviewedBy.slice(0, 320)],
  );
  if (!result.rows[0]) throw new CinemaError("投稿不存在。", 404);
  return mapSubmissionRow(result.rows[0]);
}

// ============================================================================
// Admin management queries & mutations
// ============================================================================

export async function listManageCinemaGames(db?: QueryExecutor): Promise<CinemaGame[]> {
  const executor = resolveDb(db);
  const result = await executor.query(
    `SELECT
       g.id, g.name, g.slug, g.cover_url, g.description,
       g.sort_order, g.is_visible, g.created_at, g.updated_at,
       COUNT(c.id) FILTER (WHERE c.status = 'published')::int AS published_clip_count,
       COUNT(c.id)::int AS total_clip_count,
       MAX(c.published_at) FILTER (WHERE c.status = 'published') AS latest_published_at
     FROM cinema_games g
     LEFT JOIN cinema_clips c ON c.game_id = g.id
     GROUP BY g.id
     ORDER BY g.sort_order ASC, g.created_at DESC, g.id ASC`,
  );
  return result.rows.map(mapGameRow);
}

export type SaveCinemaGameInput = {
  name: string;
  slug: string;
  coverUrl: string | null;
  description: string | null;
  sortOrder: number;
  isVisible: boolean;
};

function normalizeGameInput(input: SaveCinemaGameInput) {
  const name = input.name.trim();
  const slug = input.slug.trim().toLowerCase();
  const coverUrl = input.coverUrl?.trim() || null;
  const description = input.description?.trim() || null;
  const sortOrder = Math.trunc(input.sortOrder);

  if (!name || name.length > 80) throw new CinemaError("游戏名称长度需在 1 到 80 字符之间。", 400);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 64) {
    throw new CinemaError("slug 仅支持小写字母、数字和连字符，且不超过 64 字符。", 400);
  }
  if (!isValidCinemaCoverUrl(coverUrl)) {
    throw new CinemaError("游戏封面必须为已上传的站内封面地址。", 400);
  }
  if (description && description.length > 500) {
    throw new CinemaError("游戏简介不能超过 500 字符。", 400);
  }
  if (!Number.isSafeInteger(sortOrder) || sortOrder < -999999 || sortOrder > 999999) {
    throw new CinemaError("排序值必须是有效整数。", 400);
  }

  return { name, slug, coverUrl, description, sortOrder, isVisible: Boolean(input.isVisible) };
}

export async function createCinemaGame(
  input: SaveCinemaGameInput,
  db?: QueryExecutor,
): Promise<CinemaGame> {
  const executor = resolveDb(db);
  const clean = normalizeGameInput(input);
  const id = randomUUID();
  try {
    const result = await executor.query(
      `INSERT INTO cinema_games (id, name, slug, cover_url, description, sort_order, is_visible)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, name, slug, cover_url, description, sort_order, is_visible, created_at, updated_at,
                 0::int AS published_clip_count, 0::int AS total_clip_count, NULL::timestamptz AS latest_published_at`,
      [id, clean.name, clean.slug, clean.coverUrl, clean.description, clean.sortOrder, clean.isVisible],
    );
    return mapGameRow(result.rows[0]);
  } catch (error) {
    const pgError = error as { code?: string; constraint?: string };
    if (pgError.code === "23505") {
      throw new CinemaError(`游戏 slug“${clean.slug}”已被使用，请换一个标识。`, 409);
    }
    throw error;
  }
}

export async function updateCinemaGame(
  id: string,
  input: SaveCinemaGameInput,
  db?: QueryExecutor,
): Promise<CinemaGame> {
  const executor = resolveDb(db);
  const clean = normalizeGameInput(input);
  try {
    const result = await executor.query(
      `UPDATE cinema_games
       SET name = $2,
           slug = $3,
           cover_url = $4,
           description = $5,
           sort_order = $6,
           is_visible = $7,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id`,
      [id, clean.name, clean.slug, clean.coverUrl, clean.description, clean.sortOrder, clean.isVisible],
    );
    if (!result.rowCount) throw new CinemaError("游戏不存在。", 404);
    const reloaded = await executor.query(
      `SELECT
         g.id, g.name, g.slug, g.cover_url, g.description,
         g.sort_order, g.is_visible, g.created_at, g.updated_at,
         COUNT(c.id) FILTER (WHERE c.status = 'published')::int AS published_clip_count,
         COUNT(c.id)::int AS total_clip_count,
         MAX(c.published_at) FILTER (WHERE c.status = 'published') AS latest_published_at
       FROM cinema_games g
       LEFT JOIN cinema_clips c ON c.game_id = g.id
       WHERE g.id = $1
       GROUP BY g.id`,
      [id],
    );
    return mapGameRow(reloaded.rows[0]);
  } catch (error) {
    const pgError = error as { code?: string };
    if (pgError.code === "23505") {
      throw new CinemaError(`游戏 slug“${clean.slug}”已被使用，请换一个标识。`, 409);
    }
    throw error;
  }
}

export async function deleteCinemaGame(id: string, db?: QueryExecutor): Promise<void> {
  const executor = resolveDb(db);
  const check = await executor.query(
    `SELECT g.id, g.name, COUNT(c.id)::int AS clip_count
     FROM cinema_games g
     LEFT JOIN cinema_clips c ON c.game_id = g.id
     WHERE g.id = $1
     GROUP BY g.id`,
    [id],
  );
  if (!check.rowCount) throw new CinemaError("游戏不存在。", 404);
  const clipCount = Number(check.rows[0].clip_count);
  if (clipCount > 0) {
    throw new CinemaError(
      `该游戏下仍有 ${clipCount} 条关联切片（含草稿或隐藏切片），禁止直接删除。可先隐藏游戏，或将切片迁移/清理后再删除。`,
      409,
      { clipCount },
    );
  }
  try {
    await executor.query("DELETE FROM cinema_games WHERE id = $1", [id]);
  } catch (error) {
    const pgError = error as { code?: string };
    if (pgError.code === "23503") {
      throw new CinemaError("该游戏存在关联切片，禁止直接删除。请先隐藏游戏或处理关联切片。", 409);
    }
    throw error;
  }
}

export async function findDuplicateCinemaClip(
  platform: CinemaPlatform,
  externalId: string,
  part: number,
  excludeClipId?: string,
  db?: QueryExecutor,
): Promise<{ id: string; title: string; gameName: string; status: CinemaClipStatus } | null> {
  const executor = resolveDb(db);
  const params: unknown[] = [platform, externalId, part];
  let excludeClause = "";
  if (excludeClipId) {
    params.push(excludeClipId);
    excludeClause = `AND c.id <> $${params.length}`;
  }
  const result = await executor.query(
    `SELECT c.id, c.title, c.status, g.name AS game_name
     FROM cinema_clips c
     JOIN cinema_games g ON g.id = c.game_id
     WHERE c.platform = $1 AND c.external_id = $2 AND c.part = $3
       ${excludeClause}
     LIMIT 1`,
    params,
  );
  if (!result.rows[0]) return null;
  return {
    id: String(result.rows[0].id),
    title: String(result.rows[0].title),
    gameName: String(result.rows[0].game_name),
    status: String(result.rows[0].status) as CinemaClipStatus,
  };
}

export async function listManageCinemaClips(
  options: {
    gameId?: string;
    status?: CinemaClipStatus | "all";
    query?: string;
    sort?: CinemaClipSort;
    page?: number;
    pageSize?: number;
  } = {},
  db?: QueryExecutor,
): Promise<CinemaPagedResult<CinemaClip>> {
  const executor = resolveDb(db);
  const pageSize = Math.min(Math.max(1, Math.floor(options.pageSize ?? CINEMA_MANAGE_PAGE_SIZE)), 50);
  const requestedPage = Math.max(1, Math.floor(options.page ?? 1));
  const sort = options.sort ?? "latest";

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (options.gameId) {
    params.push(options.gameId);
    conditions.push(`c.game_id = $${params.length}`);
  }
  if (options.status && options.status !== "all") {
    params.push(options.status);
    conditions.push(`c.status = $${params.length}`);
  }
  const trimmed = options.query?.trim() ?? "";
  if (trimmed) {
    params.push(`%${escapeLikePattern(trimmed)}%`);
    const p = `$${params.length}`;
    conditions.push(`(c.title ILIKE ${p} ESCAPE '\\' OR c.author ILIKE ${p} ESCAPE '\\' OR c.external_id ILIKE ${p} ESCAPE '\\')`);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  const countResult = await executor.query(
    `SELECT COUNT(*)::int AS total
     FROM cinema_clips c
     JOIN cinema_games g ON g.id = c.game_id
     ${whereClause}`,
    params,
  );
  const total = Number(countResult.rows[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const offset = (page - 1) * pageSize;

  const listResult = await executor.query(
    `SELECT
       c.id, c.game_id, g.name AS game_name, g.slug AS game_slug,
       c.title, c.platform, c.external_id, c.part, c.source_url,
       c.cover_url, c.author, c.duration_seconds, c.live_date,
       c.source_published_at, c.published_at, c.description,
       c.status, c.created_at, c.updated_at
     FROM cinema_clips c
     JOIN cinema_games g ON g.id = c.game_id
     ${whereClause}
     ORDER BY ${clipOrderBy(sort)}
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, pageSize, offset],
  );

  return {
    items: listResult.rows.map(mapClipRow),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export type SaveCinemaClipInput = {
  gameId: string;
  sourceUrl: string;
  title: string;
  coverUrl: string | null;
  author: string;
  durationSeconds: number | null;
  liveDate: string | null;
  sourcePublishedAt: string | null;
  description: string | null;
  status: CinemaClipStatus;
};

function validateClipFields(input: SaveCinemaClipInput) {
  const normalized = normalizeSavedCinemaVideo(input.sourceUrl);
  const title = input.title.trim();
  const coverUrl = input.coverUrl?.trim() || null;
  const author = input.author.trim();
  const description = input.description?.trim() || null;
  const liveDate = input.liveDate?.trim() || null;
  const sourcePublishedAt = input.sourcePublishedAt?.trim() || null;

  if (!title || title.length > 160) {
    throw new CinemaError("视频标题长度需在 1 到 160 字符之间。", 400);
  }
  if (!isValidCinemaCoverUrl(coverUrl)) {
    throw new CinemaError("视频封面必须为已上传或已转存的站内封面地址。", 400);
  }
  if (author.length > 80) {
    throw new CinemaError("原作者名称不能超过 80 字符。", 400);
  }
  if (input.durationSeconds !== null) {
    if (!Number.isInteger(input.durationSeconds) || input.durationSeconds <= 0 || input.durationSeconds > 864_000) {
      throw new CinemaError("视频时长必须为有效正整数秒。", 400);
    }
  }
  if (liveDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(liveDate) || Number.isNaN(Date.parse(`${liveDate}T00:00:00+08:00`))) {
      throw new CinemaError("原直播日期必须为有效的 YYYY-MM-DD 格式。", 400);
    }
  }
  if (sourcePublishedAt && Number.isNaN(Date.parse(sourcePublishedAt))) {
    throw new CinemaError("原视频发布时间格式无效。", 400);
  }
  if (description && description.length > 500) {
    throw new CinemaError("切片备注不能超过 500 字符。", 400);
  }
  if (!["draft", "published", "hidden"].includes(input.status)) {
    throw new CinemaError("无效的切片状态。", 400);
  }

  return {
    ...normalized,
    gameId: input.gameId,
    title,
    coverUrl,
    author,
    durationSeconds: input.durationSeconds,
    liveDate,
    sourcePublishedAt,
    description,
    status: input.status,
  };
}

async function getClipById(id: string, executor: QueryExecutor): Promise<CinemaClip | null> {
  const result = await executor.query(
    `SELECT
       c.id, c.game_id, g.name AS game_name, g.slug AS game_slug,
       c.title, c.platform, c.external_id, c.part, c.source_url,
       c.cover_url, c.author, c.duration_seconds, c.live_date,
       c.source_published_at, c.published_at, c.description,
       c.status, c.created_at, c.updated_at
     FROM cinema_clips c
     JOIN cinema_games g ON g.id = c.game_id
     WHERE c.id = $1`,
    [id],
  );
  return result.rows[0] ? mapClipRow(result.rows[0]) : null;
}

export async function createCinemaClip(
  input: SaveCinemaClipInput,
  db?: QueryExecutor,
): Promise<CinemaClip> {
  const executor = resolveDb(db);
  const clean = validateClipFields(input);

  const gameExists = await executor.query("SELECT 1 FROM cinema_games WHERE id = $1", [clean.gameId]);
  if (!gameExists.rowCount) {
    throw new CinemaError("所选游戏分类不存在。", 400);
  }

  const duplicate = await findDuplicateCinemaClip(clean.platform, clean.externalId, clean.part, undefined, executor);
  if (duplicate) {
    throw new CinemaError(
      `该视频（${clean.externalId}${clean.part > 1 ? ` P${clean.part}` : ""}）已收录：所属游戏「${duplicate.gameName}」，标题「${duplicate.title}」。`,
      409,
      { duplicate },
    );
  }

  const id = randomUUID();
  const initialPublishedAt = clean.status === "published" ? new Date().toISOString() : null;

  try {
    await executor.query(
      `INSERT INTO cinema_clips (
         id, game_id, title, platform, external_id, part, source_url,
         cover_url, author, duration_seconds, live_date, source_published_at,
         published_at, description, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [
        id,
        clean.gameId,
        clean.title,
        clean.platform,
        clean.externalId,
        clean.part,
        clean.sourceUrl,
        clean.coverUrl,
        clean.author,
        clean.durationSeconds,
        clean.liveDate,
        clean.sourcePublishedAt,
        initialPublishedAt,
        clean.description,
        clean.status,
      ],
    );
  } catch (error) {
    const pgError = error as { code?: string };
    if (pgError.code === "23505") {
      const existing = await findDuplicateCinemaClip(clean.platform, clean.externalId, clean.part, undefined, executor);
      throw new CinemaError(
        existing
          ? `该视频已收录：所属游戏「${existing.gameName}」，标题「${existing.title}」。`
          : "该视频分集已存在，请勿重复录入。",
        409,
        existing ? { duplicate: existing } : undefined,
      );
    }
    throw error;
  }

  const created = await getClipById(id, executor);
  if (!created) throw new CinemaError("切片创建后读取失败。", 500);
  return created;
}

export async function updateCinemaClip(
  id: string,
  input: SaveCinemaClipInput,
  db?: QueryExecutor,
): Promise<CinemaClip> {
  const executor = resolveDb(db);
  const existing = await executor.query(
    "SELECT id, published_at FROM cinema_clips WHERE id = $1",
    [id],
  );
  if (!existing.rowCount) throw new CinemaError("切片不存在。", 404);

  const clean = validateClipFields(input);

  const gameExists = await executor.query("SELECT 1 FROM cinema_games WHERE id = $1", [clean.gameId]);
  if (!gameExists.rowCount) {
    throw new CinemaError("所选游戏分类不存在。", 400);
  }

  const duplicate = await findDuplicateCinemaClip(clean.platform, clean.externalId, clean.part, id, executor);
  if (duplicate) {
    throw new CinemaError(
      `该视频（${clean.externalId}${clean.part > 1 ? ` P${clean.part}` : ""}）已收录：所属游戏「${duplicate.gameName}」，标题「${duplicate.title}」。`,
      409,
      { duplicate },
    );
  }

  // First-publish semantics:
  // - Keep existing published_at forever once set (editing or hiding/republishing never refreshes it).
  // - Set published_at only on the very first transition into "published".
  const existingPublishedAt = existing.rows[0].published_at ? toIso(existing.rows[0].published_at) : null;
  const nextPublishedAt = existingPublishedAt ?? (clean.status === "published" ? new Date().toISOString() : null);

  try {
    await executor.query(
      `UPDATE cinema_clips
       SET game_id = $2,
           title = $3,
           platform = $4,
           external_id = $5,
           part = $6,
           source_url = $7,
           cover_url = $8,
           author = $9,
           duration_seconds = $10,
           live_date = $11,
           source_published_at = $12,
           published_at = COALESCE(published_at, $13),
           description = $14,
           status = $15,
           updated_at = NOW()
       WHERE id = $1`,
      [
        id,
        clean.gameId,
        clean.title,
        clean.platform,
        clean.externalId,
        clean.part,
        clean.sourceUrl,
        clean.coverUrl,
        clean.author,
        clean.durationSeconds,
        clean.liveDate,
        clean.sourcePublishedAt,
        nextPublishedAt,
        clean.description,
        clean.status,
      ],
    );
  } catch (error) {
    const pgError = error as { code?: string };
    if (pgError.code === "23505") {
      const conflict = await findDuplicateCinemaClip(clean.platform, clean.externalId, clean.part, id, executor);
      throw new CinemaError(
        conflict
          ? `该视频已收录：所属游戏「${conflict.gameName}」，标题「${conflict.title}」。`
          : "该视频分集已存在，请勿重复录入。",
        409,
        conflict ? { duplicate: conflict } : undefined,
      );
    }
    throw error;
  }

  const updated = await getClipById(id, executor);
  if (!updated) throw new CinemaError("切片更新后读取失败。", 500);
  return updated;
}

export async function deleteCinemaClip(id: string, db?: QueryExecutor): Promise<void> {
  const executor = resolveDb(db);
  const result = await executor.query("DELETE FROM cinema_clips WHERE id = $1", [id]);
  if (!result.rowCount) throw new CinemaError("切片不存在。", 404);
}
