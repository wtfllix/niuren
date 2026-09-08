import "server-only";
import { lockInteractionWrite } from "@/lib/interaction-guard";
import type { PoolClient, QueryResultRow } from "pg";
import { databaseConfigured, getDatabasePool } from "@/lib/database";
import { emptyRatingSummary, type RatingSummary, type StarDistribution } from "@/lib/rating-types";

type AggregateRow = QueryResultRow & {
  person_id: string;
  rating_count: string | number;
  rating_sum: string | number;
  star_1: string | number;
  star_2: string | number;
  star_3: string | number;
  star_4: string | number;
  star_5: string | number;
};

export function ratingsEnabled() {
  return process.env.RATINGS_ENABLED === "true" && databaseConfigured();
}

function rowToSummary(row: AggregateRow | undefined, personId: string, viewerScore: number | null): RatingSummary {
  if (!row) return { ...emptyRatingSummary(personId), viewerScore };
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
    personId,
    count,
    average: count ? Math.round((sum / count) * 10) / 10 : 0,
    distribution,
    viewerScore,
  };
}

export async function getRatingSummary(personId: string, deviceHash?: string) {
  const pool = ratingsEnabled() ? getDatabasePool() : null;
  if (!pool) return emptyRatingSummary(personId);
  const [aggregateResult, viewerResult] = await Promise.all([
    pool.query<AggregateRow>(
      `SELECT person_id, rating_count, rating_sum, star_1, star_2, star_3, star_4, star_5
       FROM rating_aggregates WHERE person_id = $1`,
      [personId],
    ),
    deviceHash
      ? pool.query<{ score: number }>(
        "SELECT score FROM ratings WHERE person_id = $1 AND device_id_hash = $2",
        [personId, deviceHash],
      )
      : Promise.resolve({ rows: [] as { score: number }[] }),
  ]);
  return rowToSummary(
    aggregateResult.rows[0],
    personId,
    viewerResult.rows[0]?.score ?? null,
  );
}

export async function getAllRatingSummaries(personIds: string[]) {
  const pool = ratingsEnabled() ? getDatabasePool() : null;
  if (!pool) return personIds.map(emptyRatingSummary);
  const result = await pool.query<AggregateRow>(
    `SELECT person_id, rating_count, rating_sum, star_1, star_2, star_3, star_4, star_5
     FROM rating_aggregates WHERE person_id = ANY($1::text[])`,
    [personIds],
  );
  const rows = new Map(result.rows.map((row) => [row.person_id, row]));
  return personIds.map((personId) => rowToSummary(rows.get(personId), personId, null));
}

async function refreshAggregate(client: PoolClient, personId: string) {
  await client.query(
    `INSERT INTO rating_aggregates (
       person_id, rating_count, rating_sum, star_1, star_2, star_3, star_4, star_5, updated_at
     )
     SELECT
       person_id,
       COUNT(*)::integer,
       COALESCE(SUM(score), 0)::integer,
       COUNT(*) FILTER (WHERE score = 1)::integer,
       COUNT(*) FILTER (WHERE score = 2)::integer,
       COUNT(*) FILTER (WHERE score = 3)::integer,
       COUNT(*) FILTER (WHERE score = 4)::integer,
       COUNT(*) FILTER (WHERE score = 5)::integer,
       NOW()
     FROM ratings
     WHERE person_id = $1
     GROUP BY person_id
     ON CONFLICT (person_id) DO UPDATE SET
       rating_count = EXCLUDED.rating_count,
       rating_sum = EXCLUDED.rating_sum,
       star_1 = EXCLUDED.star_1,
       star_2 = EXCLUDED.star_2,
       star_3 = EXCLUDED.star_3,
       star_4 = EXCLUDED.star_4,
       star_5 = EXCLUDED.star_5,
       updated_at = NOW()`,
    [personId],
  );
}

export async function saveRating(personId: string, deviceHash: string, score: number) {
  const pool = ratingsEnabled() ? getDatabasePool() : null;
  if (!pool) throw new Error("互动默契评分尚未启用。");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await lockInteractionWrite(client, deviceHash);
    // Serialize writes for the same person so a slower aggregate refresh cannot
    // overwrite a newer result from another concurrent transaction.
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [personId],
    );
    await client.query(
      `INSERT INTO ratings (person_id, device_id_hash, score)
       VALUES ($1, $2, $3)
       ON CONFLICT (person_id, device_id_hash) DO UPDATE SET
         score = EXCLUDED.score,
         updated_at = NOW()`,
      [personId, deviceHash, score],
    );
    await refreshAggregate(client, personId);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  return getRatingSummary(personId, deviceHash);
}
