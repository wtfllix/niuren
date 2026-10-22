import "server-only";
import type { PoolClient } from "pg";
import { ACCOUNT_EVENT_STICKER_IDS, getHonorById, isEventStickerId, type EventStickerProgress } from "@/lib/account-honors";
import { databaseConfigured, getDatabasePool } from "@/lib/database";

type EventStickerClient = Pick<PoolClient, "query">;

// Same key on rating writes, comment approvals and merges serializes the two
// actions that can complete one event sticker.
export async function lockEventSticker(client: EventStickerClient, deviceHash: string, eventId: string) {
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1, 9))",
    [`event-sticker:${deviceHash}:${eventId}`],
  );
}

export async function getEventStickerProgress(deviceHash: string): Promise<Map<string, EventStickerProgress>> {
  const progress = new Map<string, EventStickerProgress>(
    ACCOUNT_EVENT_STICKER_IDS.map((eventId) => [eventId, { rated: false, commented: false }]),
  );
  if (!databaseConfigured() || !ACCOUNT_EVENT_STICKER_IDS.length) return progress;
  const result = await getDatabasePool()!.query<{ event_id: string; rated: boolean; commented: boolean }>(
    `SELECT event_id,
       BOOL_OR(kind = 'rating') AS rated,
       BOOL_OR(kind = 'comment') AS commented
     FROM (
       SELECT event_id, 'rating' AS kind
       FROM event_ratings
       WHERE device_id_hash = $1 AND event_id = ANY($2::text[])
       UNION ALL
       SELECT event_id, 'comment' AS kind
       FROM event_comments
       WHERE device_id_hash = $1 AND status = 'approved' AND event_id = ANY($2::text[])
     ) activity
     GROUP BY event_id`,
    [deviceHash, ACCOUNT_EVENT_STICKER_IDS],
  );
  for (const row of result.rows) {
    if (!progress.has(row.event_id)) continue;
    progress.set(row.event_id, { rated: Boolean(row.rated), commented: Boolean(row.commented) });
  }
  return progress;
}

export async function grantEventStickerForAccount(
  client: EventStickerClient,
  { userId, deviceHash, eventId }: { userId: string; deviceHash: string; eventId: string },
): Promise<string | null> {
  if (!isEventStickerId(eventId)) return null;
  await lockEventSticker(client, deviceHash, eventId);
  const eligibility = await client.query<{ eligible: boolean }>(
    `SELECT
       EXISTS (
         SELECT 1 FROM event_ratings rating
         WHERE rating.event_id = $1 AND rating.device_id_hash = $2
       ) AND EXISTS (
         SELECT 1 FROM event_comments comment
         WHERE comment.event_id = $1 AND comment.device_id_hash = $2 AND comment.status = 'approved'
       ) AS eligible`,
    [eventId, deviceHash],
  );
  if (!eligibility.rows[0]?.eligible) return null;

  const inserted = await client.query<{ honor_id: string }>(
    `INSERT INTO user_honors (user_id, honor_id, source, metadata)
     VALUES ($1, $2, 'event_interaction', $3::jsonb)
     ON CONFLICT (user_id, honor_id) DO NOTHING
     RETURNING honor_id`,
    [userId, eventId, JSON.stringify({ eventId })],
  );
  return inserted.rowCount ? eventId : null;
}

/** Resolves an approved comment's identity; anonymous comments wait for the merge. */
export async function grantEventStickerForApprovedComment(
  client: EventStickerClient,
  { eventId, deviceHash }: { eventId: string; deviceHash: string },
): Promise<string | null> {
  if (!isEventStickerId(eventId)) return null;
  const identity = await client.query<{ user_id: string }>(
    `SELECT identity.user_id
     FROM interaction_identities identity
     JOIN auth_users account ON account.id = identity.user_id AND NOT account.banned
     WHERE identity.id = $1 AND identity.kind = 'account' AND identity.user_id IS NOT NULL`,
    [deviceHash],
  );
  if (!identity.rowCount) return null;
  return grantEventStickerForAccount(client, {
    userId: identity.rows[0].user_id,
    deviceHash,
    eventId,
  });
}

/** Merge-time backfill for all event stickers currently earned by the account. */
export async function reconcileEventStickers(
  client: EventStickerClient,
  { userId, deviceHash }: { userId: string; deviceHash: string },
): Promise<string[]> {
  if (!ACCOUNT_EVENT_STICKER_IDS.length) return [];
  const result = await client.query<{ honor_id: string }>(
    `INSERT INTO user_honors (user_id, honor_id, unlocked_at, source, metadata)
     SELECT $1, sticker.event_id,
       GREATEST(rating.created_at, comment.first_approved_at),
       'event_interaction_merge',
       jsonb_build_object('eventId', sticker.event_id)
     FROM UNNEST($3::text[]) AS sticker(event_id)
     JOIN event_ratings rating
       ON rating.event_id = sticker.event_id AND rating.device_id_hash = $2
     JOIN (
       SELECT event_id, MIN(COALESCE(reviewed_at, created_at)) AS first_approved_at
       FROM event_comments
       WHERE device_id_hash = $2 AND status = 'approved'
       GROUP BY event_id
     ) comment ON comment.event_id = sticker.event_id
     ON CONFLICT (user_id, honor_id) DO NOTHING
     RETURNING honor_id`,
    [userId, deviceHash, ACCOUNT_EVENT_STICKER_IDS],
  );
  return result.rows.map((row) => row.honor_id);
}

export function eventStickerUnlock(eventId: string | null) {
  if (!eventId) return null;
  const honor = getHonorById(eventId);
  return honor ? { id: honor.id, label: honor.label } : null;
}
