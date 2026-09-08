import "server-only";
import { lockInteractionWrite } from "@/lib/interaction-guard";
import type { PoolClient, QueryResultRow } from "pg";
import { databaseConfigured, getDatabasePool } from "@/lib/database";
import { danmuHotContentId, normalizeDanmuHotContent } from "@/lib/danmu-hot-content";
import { shanghaiDate, validDanmuDate, danmuDayWindows } from "@/lib/danmu/range";
import type { AdminDanmuHotItem, DanmuHotItem, DanmuHotSort, DanmuHotStatus, DanmuHotSource } from "@/lib/danmu-hot-types";

type ImportedMessage = { content: string; messageCount: number; rank: number };
type HotRow = QueryResultRow & {
  id: string;
  display_content: string;
  status?: DanmuHotStatus;
  first_seen_date: string | Date;
  last_seen_date: string | Date;
  total_message_count: string | number;
  active_session_count: string | number;
  like_count: string | number;
  favorite_count: string | number;
  liked_by_viewer?: boolean;
  favorited_by_viewer?: boolean;
  variants?: unknown;
  day_message_count?: string | number;
  day_count_exact?: boolean;
  peak_message_count?: string | number;
  peak_window_index?: number;
};

export class DanmuHotItemNotFoundError extends Error {}
export class DanmuHotMergeError extends Error {}

export function danmuHotEnabled() {
  return process.env.DANMU_HOT_RANKING_ENABLED === "true" && databaseConfigured();
}

function isoDate(value: string | Date) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
}

function toHotItem(row: HotRow): DanmuHotItem {
  return {
    id: row.id,
    content: row.display_content,
    firstSeenDate: isoDate(row.first_seen_date),
    lastSeenDate: isoDate(row.last_seen_date),
    totalMessageCount: Number(row.total_message_count),
    activeSessionCount: Number(row.active_session_count),
    likeCount: Number(row.like_count),
    favoriteCount: Number(row.favorite_count),
    likedByViewer: Boolean(row.liked_by_viewer),
    favoritedByViewer: Boolean(row.favorited_by_viewer),
  };
}

function validDate(date: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(new Date(`${date}T00:00:00Z`).valueOf());
}

export async function importDanmuSessionTopMessages(sessionStartedAt: string, sessionEndedAt: string | null, messages: ImportedMessage[]) {
  return importDanmuMessages(sessionStartedAt, sessionEndedAt, messages);
}

export async function importDanmuDailyTopMessages(date: string, messages: ImportedMessage[]) {
  if (!validDanmuDate(date)) throw new Error("日期无效。");
  return importDanmuMessages(`${date}T00:00:00+08:00`, `${date}T23:59:59+08:00`, messages, date);
}

export async function importDanmuWindowTopMessages(date: string, index: number, messages: ImportedMessage[]) {
  const window = danmuDayWindows(date)[index];
  if (!Number.isInteger(index) || !window) throw new Error("时段无效。");
  return importDanmuMessages(window.from, window.to, messages, date, index);
}

export async function importDanmuDayWindowSnapshot(date: string, daily: ImportedMessage[], windows: Array<{ index: number; skipped: boolean; items: ImportedMessage[] }>) {
  if (!danmuHotEnabled() || !validDanmuDate(date)) throw new Error("分时快照不可导入。");
  const allowed = danmuDayWindows(date);
  const indices = new Set<number>();
  for (const window of windows) {
    if (!Number.isInteger(window.index) || !allowed[window.index] || indices.has(window.index)) throw new Error("时段无效或重复。");
    indices.add(window.index);
  }
  const validWindows = windows.filter((window) => !window.skipped);
  const snapshots = [{ index: -1, items: daily }, ...validWindows];
  const records: Array<{ id: string; content: string; slot: number; count: number; rank: number }> = [];
  for (const snapshot of snapshots) {
    const normalized = new Map<string, (typeof records)[number]>();
    for (const message of snapshot.items) {
      const content = normalizeDanmuHotContent(message.content);
      if (!content || content.length > 1_000 || !Number.isSafeInteger(message.messageCount) || message.messageCount < 0
        || !Number.isSafeInteger(message.rank) || message.rank < 1 || message.rank > (snapshot.index === -1 ? 100 : 50)) continue;
      const id = danmuHotContentId(content);
      const existing = normalized.get(id);
      if (existing) {
        existing.count += message.messageCount;
        existing.rank = Math.min(existing.rank, message.rank);
        if (!Number.isSafeInteger(existing.count)) throw new Error("弹幕计数超出安全范围。");
      } else normalized.set(id, { id, content, slot: snapshot.index, count: message.messageCount, rank: message.rank });
    }
    records.push(...normalized.values());
  }
  const pool = getDatabasePool();
  if (!pool) throw new Error("数据库尚未配置。");
  const client = await pool.connect();
  const payload = JSON.stringify(records);
  const recordset = `jsonb_to_recordset($1::jsonb) AS r(id text, content text, slot integer, count bigint, rank integer)`;
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '15s'");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`danmu-day:${date}`]);
    // Stabilize variant ownership against manual merges and concurrent legacy imports.
    // Readers remain unblocked; all snapshot writes below are set-based and bounded.
    await client.query("LOCK TABLE danmu_hot_items, danmu_hot_variants IN SHARE ROW EXCLUSIVE MODE");
    await client.query(
      `INSERT INTO danmu_hot_items (id, display_content, first_seen_date, last_seen_date)
       SELECT DISTINCT ON (COALESCE(v.item_id, r.id)) COALESCE(v.item_id, r.id), r.content, $2::date, $2::date
       FROM ${recordset} LEFT JOIN danmu_hot_variants v ON v.normalized_content = r.content
       ORDER BY COALESCE(v.item_id, r.id), r.content
       ON CONFLICT (id) DO UPDATE SET
         first_seen_date = LEAST(danmu_hot_items.first_seen_date, EXCLUDED.first_seen_date),
         last_seen_date = GREATEST(danmu_hot_items.last_seen_date, EXCLUDED.last_seen_date), updated_at = NOW()`,
      [payload, date],
    );
    await client.query(
      `INSERT INTO danmu_hot_variants (id, item_id, content, normalized_content)
       SELECT DISTINCT r.id, r.id, r.content, r.content FROM ${recordset}
       WHERE NOT EXISTS (SELECT 1 FROM danmu_hot_variants v WHERE v.normalized_content = r.content)
       ON CONFLICT (normalized_content) DO NOTHING`, [payload],
    );
    await client.query("DELETE FROM danmu_hot_daily_counts WHERE observed_date = $1::date", [date]);
    await client.query("DELETE FROM danmu_hot_window_counts WHERE observed_date = $1::date AND window_index = ANY($2::integer[])", [date, validWindows.map((window) => window.index)]);
    await client.query(
      `INSERT INTO danmu_hot_daily_counts (variant_id, observed_date, message_count, source_rank)
       SELECT v.id, $2::date, r.count, r.rank FROM ${recordset}
       JOIN danmu_hot_variants v ON v.normalized_content = r.content WHERE r.slot = -1`, [payload, date],
    );
    await client.query(
      `INSERT INTO danmu_hot_window_counts (variant_id, observed_date, window_index, message_count, source_rank)
       SELECT v.id, $2::date, r.slot, r.count, r.rank FROM ${recordset}
       JOIN danmu_hot_variants v ON v.normalized_content = r.content WHERE r.slot >= 0`, [payload, date],
    );
    await client.query("COMMIT");
    return { completed: validWindows.length, skipped: windows.length - validWindows.length, total: windows.length,
      imported: records.filter((record) => record.slot >= 0).length };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

async function importDanmuMessages(sessionStartedAt: string, sessionEndedAt: string | null, messages: ImportedMessage[], date?: string, windowIndex?: number) {
  if (!danmuHotEnabled()) throw new Error("弹幕热榜尚未启用。");
  const startedAt = new Date(sessionStartedAt);
  if (Number.isNaN(startedAt.getTime())) throw new Error("场次开始时间无效。");
  const endedAt = sessionEndedAt ? new Date(sessionEndedAt) : new Date();
  if (Number.isNaN(endedAt.getTime()) || endedAt < startedAt) throw new Error("场次结束时间无效。");
  const observedDate = shanghaiDate(startedAt);
  const endedDate = shanghaiDate(endedAt);
  if (!validDate(observedDate)) throw new Error("场次日期无效。");
  const candidates = messages.flatMap((message) => {
    const content = normalizeDanmuHotContent(message.content);
    if (!content || content.length > 1_000) return [];
    if (!Number.isSafeInteger(message.messageCount) || message.messageCount < 0) return [];
    if (!Number.isSafeInteger(message.rank) || message.rank < 1 || message.rank > (windowIndex === undefined ? 100 : 50)) return [];
    return [{ ...message, content, id: danmuHotContentId(content) }];
  });
  const byId = new Map<string, (typeof candidates)[number]>();
  for (const message of candidates) {
    const existing = byId.get(message.id);
    if (existing) {
      existing.messageCount += message.messageCount;
      existing.rank = Math.min(existing.rank, message.rank);
    } else byId.set(message.id, { ...message });
  }
  const normalized = [...byId.values()];
  const pool = getDatabasePool();
  if (!pool) throw new Error("数据库尚未配置。");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (date) {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`danmu-day:${date}`]);
      if (windowIndex === undefined) await client.query("DELETE FROM danmu_hot_daily_counts WHERE observed_date = $1::date", [date]);
      else await client.query("DELETE FROM danmu_hot_window_counts WHERE observed_date = $1::date AND window_index = $2", [date, windowIndex]);
    } else await client.query(
      `DELETE FROM danmu_hot_session_counts
       WHERE is_legacy_daily = TRUE
         AND (session_started_at AT TIME ZONE 'Asia/Shanghai')::date BETWEEN $1::date AND $2::date`,
      [observedDate, endedDate],
    );
    for (const message of normalized) {
      const existingVariant = await client.query<{ item_id: string; id: string }>(
        "SELECT item_id, id FROM danmu_hot_variants WHERE normalized_content = $1",
        [message.content],
      );
      const itemId = existingVariant.rows[0]?.item_id ?? message.id;
      const variantId = existingVariant.rows[0]?.id ?? message.id;
      await client.query(
        `INSERT INTO danmu_hot_items (id, display_content, first_seen_date, last_seen_date)
         VALUES ($1, $2, $3, $3)
         ON CONFLICT (id) DO UPDATE SET
           first_seen_date = LEAST(danmu_hot_items.first_seen_date, EXCLUDED.first_seen_date),
           last_seen_date = GREATEST(danmu_hot_items.last_seen_date, EXCLUDED.last_seen_date),
           updated_at = NOW()`,
        [itemId, message.content, observedDate],
      );
      if (!existingVariant.rows[0]) {
        await client.query(
          `INSERT INTO danmu_hot_variants (id, item_id, content, normalized_content)
           VALUES ($1, $1, $2, $2)
           ON CONFLICT (normalized_content) DO NOTHING`,
          [variantId, message.content],
        );
      }
      if (windowIndex !== undefined) {
        await client.query(
          `INSERT INTO danmu_hot_window_counts (variant_id, observed_date, window_index, message_count, source_rank)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (variant_id, observed_date, window_index) DO UPDATE SET
             message_count = EXCLUDED.message_count, source_rank = EXCLUDED.source_rank, updated_at = NOW()`,
          [variantId, date, windowIndex, message.messageCount, message.rank],
        );
      } else await client.query(
        date ? `INSERT INTO danmu_hot_daily_counts (variant_id, observed_date, message_count, source_rank)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (variant_id, observed_date) DO UPDATE SET
           message_count = EXCLUDED.message_count, source_rank = EXCLUDED.source_rank, updated_at = NOW()` :
        `INSERT INTO danmu_hot_session_counts (variant_id, session_started_at, message_count, source_rank)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (variant_id, session_started_at) DO UPDATE SET
           message_count = EXCLUDED.message_count,
           source_rank = EXCLUDED.source_rank,
           updated_at = NOW()`,
        [variantId, date ?? startedAt, message.messageCount, message.rank],
      );
    }
    await client.query("COMMIT");
    return { imported: normalized.length, sessionStartedAt: startedAt.toISOString() };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

// Non-overlapping windows provide a lower bound; a daily snapshot may cover more sends.
const recordedDaysSql = `SELECT variant_id, observed_date, MAX(message_count) AS message_count,
    BOOL_OR(exact) AND MAX(message_count) FILTER (WHERE exact) >= MAX(message_count) AS exact
  FROM (
    SELECT variant_id, observed_date, message_count::bigint, TRUE AS exact FROM danmu_hot_daily_counts
    UNION ALL
    SELECT variant_id, observed_date, SUM(message_count), FALSE AS exact
    FROM danmu_hot_window_counts GROUP BY variant_id, observed_date
  ) counts GROUP BY variant_id, observed_date`;
// Daily and session snapshots overlap; report the larger recorded total, never their sum.
const recordedTotalSql = `GREATEST(COALESCE(SUM(session.message_count), 0),
  COALESCE((SELECT SUM(daily.message_count) FROM (${recordedDaysSql}) daily
    JOIN danmu_hot_variants daily_variant ON daily_variant.id = daily.variant_id
    WHERE daily_variant.item_id = item.id), 0))`;
const aggregateSql = `SELECT item.id, item.display_content, item.status,
  item.first_seen_date::text AS first_seen_date, item.last_seen_date::text AS last_seen_date,
  ${recordedTotalSql} AS total_message_count,
  COUNT(DISTINCT session.session_started_at) AS active_session_count,
  item.like_count, item.favorite_count`;
const aggregateJoins = `FROM danmu_hot_items AS item
  JOIN danmu_hot_variants AS variant ON variant.item_id = item.id
  LEFT JOIN danmu_hot_session_counts AS session ON session.variant_id = variant.id`;

export async function getPublishedDanmuHotItems(deviceHash: string, sort: DanmuHotSort) {
  const pool = danmuHotEnabled() ? getDatabasePool() : null;
  if (!pool) return [];
  const favoritesOnly = sort === "favorites";
  const orderBy = sort === "likes"
    ? "item.like_count DESC, total_message_count DESC, item.id"
    : sort === "favorites"
      ? "favorite.created_at DESC, item.id"
      : "total_message_count DESC, item.like_count DESC, item.id";
  const result = await pool.query<HotRow>(
    `${aggregateSql},
       EXISTS (SELECT 1 FROM danmu_hot_likes viewer_like WHERE viewer_like.item_id = item.id AND viewer_like.device_id_hash = $1) AS liked_by_viewer,
       EXISTS (SELECT 1 FROM danmu_hot_favorites viewer_favorite WHERE viewer_favorite.item_id = item.id AND viewer_favorite.device_id_hash = $1) AS favorited_by_viewer
     ${aggregateJoins}
     ${favoritesOnly ? "JOIN danmu_hot_favorites AS favorite ON favorite.item_id = item.id AND favorite.device_id_hash = $1" : ""}
     WHERE item.status = 'published'
     GROUP BY item.id${favoritesOnly ? ", favorite.created_at" : ""}
     ORDER BY ${orderBy}
     LIMIT 100`,
    [deviceHash],
  );
  return result.rows.map(toHotItem);
}

export async function getAdminDanmuHotItems(status: DanmuHotStatus, query = "", date?: string, source: DanmuHotSource = "daily", offset = 0) {
  if (date && !validDanmuDate(date)) throw new Error("日期无效。");
  const pool = danmuHotEnabled() ? getDatabasePool() : null;
  if (!pool) return [];
  const result = await pool.query<HotRow>(
    `${aggregateSql},
       (SELECT SUM(daily.message_count) FROM (${recordedDaysSql}) daily
         JOIN danmu_hot_variants dv ON dv.id = daily.variant_id
         WHERE dv.item_id = item.id AND daily.observed_date = $3::date) AS day_message_count,
       (SELECT BOOL_AND(COALESCE(daily.exact, FALSE)) FROM (${recordedDaysSql}) daily
         JOIN danmu_hot_variants dv ON dv.id = daily.variant_id
         WHERE dv.item_id = item.id AND daily.observed_date = $3::date) AS day_count_exact,
       peak.message_count AS peak_message_count, peak.window_index AS peak_window_index,
       COALESCE(jsonb_agg(DISTINCT jsonb_build_object('id', variant.id, 'content', variant.content)), '[]'::jsonb) AS variants
     ${aggregateJoins}
     LEFT JOIN LATERAL (
       SELECT w.window_index, SUM(w.message_count) AS message_count
       FROM danmu_hot_window_counts w JOIN danmu_hot_variants v ON v.id = w.variant_id
       WHERE v.item_id = item.id AND w.observed_date = $3::date
       GROUP BY w.window_index ORDER BY message_count DESC, w.window_index LIMIT 1
     ) peak ON TRUE
     WHERE item.status = $1 AND ($2 = '' OR item.display_content ILIKE '%' || $2 || '%')
       AND ($3::date IS NULL OR EXISTS (SELECT 1 FROM ${source === "windows" ? "danmu_hot_window_counts" : "danmu_hot_daily_counts"} daily
         JOIN danmu_hot_variants dv ON dv.id = daily.variant_id
         WHERE dv.item_id = item.id AND daily.observed_date = $3::date))
     GROUP BY item.id, peak.message_count, peak.window_index
     ORDER BY ${source === "windows" ? "peak_message_count" : date ? "day_message_count" : "total_message_count"} DESC NULLS LAST, item.id
     LIMIT 101 OFFSET $4`,
    [status, query.trim(), date ?? null, offset],
  );
  return result.rows.map((row) => {
    const item = toHotItem(row);
    const rawVariants = Array.isArray(row.variants) ? row.variants : [];
    return {
      ...item,
      ...(date ? { dayMessageCount: Number(row.day_message_count ?? 0) } : {}),
      dayCountExact: Boolean(row.day_count_exact),
      ...(row.peak_window_index == null ? {} : { peakMessageCount: Number(row.peak_message_count), peakWindowIndex: row.peak_window_index }),
      status: row.status ?? status,
      variants: rawVariants.map((variant) => ({
        id: String((variant as { id?: unknown }).id ?? ""),
        content: String((variant as { content?: unknown }).content ?? ""),
      })),
    } satisfies AdminDanmuHotItem;
  });
}

export async function reviewDanmuHotItem(id: string, status: DanmuHotStatus, displayContent: string, reviewer: string) {
  const content = normalizeDanmuHotContent(displayContent);
  if (!content || content.length > 1_000) throw new Error("展示文案无效。");
  const pool = danmuHotEnabled() ? getDatabasePool() : null;
  if (!pool) throw new Error("弹幕热榜尚未启用。");
  const result = await pool.query(
    `UPDATE danmu_hot_items SET status = $2, display_content = $3,
       reviewed_at = NOW(), reviewed_by = $4, updated_at = NOW() WHERE id = $1`,
    [id, status, content, reviewer],
  );
  if (!result.rowCount) throw new DanmuHotItemNotFoundError("没有找到这条弹幕。");
}

async function refreshReactionCount(client: PoolClient, id: string, reaction: "like" | "favorite") {
  const table = reaction === "like" ? "danmu_hot_likes" : "danmu_hot_favorites";
  const column = reaction === "like" ? "like_count" : "favorite_count";
  const result = await client.query<{ count: string | number }>(`SELECT COUNT(*) AS count FROM ${table} WHERE item_id = $1`, [id]);
  const count = Number(result.rows[0]?.count ?? 0);
  await client.query(`UPDATE danmu_hot_items SET ${column} = $2, updated_at = NOW() WHERE id = $1`, [id, count]);
  return count;
}

export async function setDanmuHotReaction(id: string, deviceHash: string, reaction: "like" | "favorite", active: boolean) {
  const pool = danmuHotEnabled() ? getDatabasePool() : null;
  if (!pool) throw new Error("弹幕热榜尚未启用。");
  const table = reaction === "like" ? "danmu_hot_likes" : "danmu_hot_favorites";
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await lockInteractionWrite(client, deviceHash);
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`${reaction}:${id}`]);
    const item = await client.query<{ exists: boolean }>(
      "SELECT EXISTS (SELECT 1 FROM danmu_hot_items WHERE id = $1 AND status = 'published') AS exists", [id],
    );
    if (!item.rows[0]?.exists) throw new DanmuHotItemNotFoundError("没有找到这条已收录弹幕。");
    if (active) {
      await client.query(`INSERT INTO ${table} (item_id, device_id_hash) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [id, deviceHash]);
    } else {
      await client.query(`DELETE FROM ${table} WHERE item_id = $1 AND device_id_hash = $2`, [id, deviceHash]);
    }
    const count = await refreshReactionCount(client, id, reaction);
    await client.query("COMMIT");
    return { reaction, active, count };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function mergeDanmuHotItems(sourceId: string, targetId: string, reviewer: string) {
  if (sourceId === targetId) throw new DanmuHotMergeError("不能合并同一条弹幕。");
  const pool = danmuHotEnabled() ? getDatabasePool() : null;
  if (!pool) throw new Error("弹幕热榜尚未启用。");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await lockInteractionWrite(client);
    const items = await client.query<{ id: string }>("SELECT id FROM danmu_hot_items WHERE id = ANY($1::text[]) FOR UPDATE", [[sourceId, targetId]]);
    if (items.rows.length !== 2) throw new DanmuHotItemNotFoundError("待合并的弹幕不存在。");
    await client.query("UPDATE danmu_hot_variants SET item_id = $2 WHERE item_id = $1", [sourceId, targetId]);
    await client.query(`INSERT INTO danmu_hot_likes (item_id, device_id_hash) SELECT $2, device_id_hash FROM danmu_hot_likes WHERE item_id = $1 ON CONFLICT DO NOTHING`, [sourceId, targetId]);
    await client.query(`INSERT INTO danmu_hot_favorites (item_id, device_id_hash) SELECT $2, device_id_hash FROM danmu_hot_favorites WHERE item_id = $1 ON CONFLICT DO NOTHING`, [sourceId, targetId]);
    await client.query("DELETE FROM danmu_hot_items WHERE id = $1", [sourceId]);
    await refreshReactionCount(client, targetId, "like");
    await refreshReactionCount(client, targetId, "favorite");
    await client.query(
      `UPDATE danmu_hot_items AS item SET first_seen_date = summary.first_seen,
         last_seen_date = summary.last_seen, reviewed_at = NOW(), reviewed_by = $2, updated_at = NOW()
       FROM (SELECT MIN(observed_date) AS first_seen, MAX(observed_date) AS last_seen
         FROM (
           SELECT (session.session_started_at AT TIME ZONE 'Asia/Shanghai')::date AS observed_date
           FROM danmu_hot_variants variant JOIN danmu_hot_session_counts session ON session.variant_id = variant.id
           WHERE variant.item_id = $1
           UNION ALL
           SELECT daily.observed_date FROM danmu_hot_variants variant
           JOIN danmu_hot_daily_counts daily ON daily.variant_id = variant.id WHERE variant.item_id = $1
           UNION ALL
           SELECT w.observed_date FROM danmu_hot_variants variant
           JOIN danmu_hot_window_counts w ON w.variant_id = variant.id WHERE variant.item_id = $1
           UNION ALL
           SELECT first_seen_date FROM danmu_hot_items WHERE id = $1
           UNION ALL
           SELECT last_seen_date FROM danmu_hot_items WHERE id = $1
         ) dates) summary WHERE item.id = $1`,
      [targetId, reviewer],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
