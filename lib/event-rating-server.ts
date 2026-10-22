import "server-only";
import { lockInteractionWrite } from "@/lib/interaction-guard";
import type { PoolClient, QueryResultRow } from "pg";
import { databaseConfigured, getDatabasePool } from "@/lib/database";
import { emptyRatingSummary, type RatingSummary, type StarDistribution } from "@/lib/rating-types";
import type { AccountSession } from "@/lib/account-server";
import { awardInteractionPoints, lockRewardWallet, recordRewardSubmission } from "@/lib/interaction-reward-server";
import { eventStickerUnlock, grantEventStickerForAccount } from "@/lib/event-sticker-server";

type EventAggregateRow = QueryResultRow & {
  event_id: string;
  rating_count: string | number;
  rating_sum: string | number;
  star_1: string | number;
  star_2: string | number;
  star_3: string | number;
  star_4: string | number;
  star_5: string | number;
};

export function eventRatingsEnabled() {
  return process.env.RATINGS_ENABLED === "true" && databaseConfigured();
}

function rowToSummary(row: EventAggregateRow | undefined, eventId: string, viewerScore: number | null): RatingSummary {
  if (!row) return { ...emptyRatingSummary(eventId), viewerScore };
  const count = Number(row.rating_count);
  const sum = Number(row.rating_sum);
  const distribution: StarDistribution = [
    Number(row.star_1),
    Number(row.star_2),
    Number(row.star_3),
    Number(row.star_4),
    Number(row.star_5),
  ];
  return {
    personId: eventId,
    count,
    average: count ? Math.round((sum / count) * 10) / 10 : 0,
    distribution,
    viewerScore,
  };
}

export async function getEventRatingSummary(eventId: string, deviceHash?: string) {
  const pool = eventRatingsEnabled() ? getDatabasePool() : null;
  if (!pool) return emptyRatingSummary(eventId);
  const [aggregateResult, viewerResult] = await Promise.all([
    pool.query<EventAggregateRow>(
      `SELECT event_id, rating_count, rating_sum, star_1, star_2, star_3, star_4, star_5
       FROM event_rating_aggregates WHERE event_id = $1`,
      [eventId],
    ),
    deviceHash
      ? pool.query<{ score: number }>(
        "SELECT score FROM event_ratings WHERE event_id = $1 AND device_id_hash = $2",
        [eventId, deviceHash],
      )
      : Promise.resolve({ rows: [] as { score: number }[] }),
  ]);
  return rowToSummary(aggregateResult.rows[0], eventId, viewerResult.rows[0]?.score ?? null);
}

export async function getAllEventRatingSummaries(eventIds: string[]) {
  const pool = eventRatingsEnabled() ? getDatabasePool() : null;
  if (!pool) return eventIds.map(emptyRatingSummary);
  const result = await pool.query<EventAggregateRow>(
    `SELECT event_id, rating_count, rating_sum, star_1, star_2, star_3, star_4, star_5
     FROM event_rating_aggregates WHERE event_id = ANY($1::text[])`,
    [eventIds],
  );
  const rows = new Map(result.rows.map((row) => [row.event_id, row]));
  return eventIds.map((eventId) => rowToSummary(rows.get(eventId), eventId, null));
}

async function refreshEventAggregate(client: PoolClient, eventId: string) {
  await client.query(
    `INSERT INTO event_rating_aggregates (
       event_id, rating_count, rating_sum, star_1, star_2, star_3, star_4, star_5, updated_at
     )
     SELECT
       event_id,
       COUNT(*)::integer,
       COALESCE(SUM(score), 0)::integer,
       COUNT(*) FILTER (WHERE score = 1)::integer,
       COUNT(*) FILTER (WHERE score = 2)::integer,
       COUNT(*) FILTER (WHERE score = 3)::integer,
       COUNT(*) FILTER (WHERE score = 4)::integer,
       COUNT(*) FILTER (WHERE score = 5)::integer,
       NOW()
     FROM event_ratings
     WHERE event_id = $1
     GROUP BY event_id
     ON CONFLICT (event_id) DO UPDATE SET
       rating_count = EXCLUDED.rating_count,
       rating_sum = EXCLUDED.rating_sum,
       star_1 = EXCLUDED.star_1,
       star_2 = EXCLUDED.star_2,
       star_3 = EXCLUDED.star_3,
       star_4 = EXCLUDED.star_4,
       star_5 = EXCLUDED.star_5,
       updated_at = NOW()`,
    [eventId],
  );
}

export async function saveEventRating(eventId: string, deviceHash: string, score: number, session?: AccountSession) {
  const pool = eventRatingsEnabled() ? getDatabasePool() : null;
  if (!pool) throw new Error("行程评分尚未启用。");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await lockInteractionWrite(client, deviceHash);
    const wallet = await lockRewardWallet(client, session ? { userId: session.user.id, sessionId: session.session.id } : undefined, deviceHash);
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 4))", [eventId]);
    // Updating a pre-existing/merged rating is not proof of historical eligibility.
    const previous = await client.query("SELECT 1 FROM event_ratings WHERE event_id=$1 AND device_id_hash=$2", [eventId, deviceHash]);
    await client.query(
      `INSERT INTO event_ratings (event_id, device_id_hash, score)
       VALUES ($1, $2, $3)
       ON CONFLICT (event_id, device_id_hash) DO UPDATE SET
         score = EXCLUDED.score,
         updated_at = NOW()`,
      [eventId, deviceHash, score],
    );
    await refreshEventAggregate(client, eventId);
    const submissionId = await recordRewardSubmission(client, "event_rating", eventId, JSON.stringify([eventId, deviceHash]), deviceHash, wallet);
    const reward = await awardInteractionPoints(client, previous.rowCount ? null : wallet, "event_rating", eventId, { activity_id: eventId, submission_id: submissionId });
    const unlockedHonor = session
      ? eventStickerUnlock(await grantEventStickerForAccount(client, { userId: session.user.id, deviceHash, eventId }))
      : null;
    const rating = await getSummaryInTransaction(client, eventId, score);
    await client.query("COMMIT");
    return { ...rating, reward, unlockedHonor };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function getSummaryInTransaction(client: PoolClient, eventId: string, score: number) {
  const result = await client.query<EventAggregateRow>("SELECT * FROM event_rating_aggregates WHERE event_id=$1", [eventId]);
  return rowToSummary(result.rows[0], eventId, score);
}
