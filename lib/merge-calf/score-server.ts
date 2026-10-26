import "server-only";
import { createHash } from "node:crypto";
import { getDatabasePool } from "@/lib/database";
import { authEnabled } from "@/lib/auth-config";
import { accountDisplayName } from "@/lib/account-profile-validation";
import type { AccountSession } from "@/lib/account-server";
import { DEFAULT_PROFILE } from "@/lib/merge-calf/core/profiles";
import { MERGE_CALF_BOARD_LIMIT, MERGE_CALF_SUBMIT_LIMIT, validateMergeCalfRun, type MergeCalfRun } from "@/lib/merge-calf/core/score";
import type { MergeCalfLeaderboardEntry, MergeCalfViewer } from "@/lib/merge-calf/leaderboard-types";

export type MergeCalfLeaderboard = {
  entries: MergeCalfLeaderboardEntry[];
  viewer: MergeCalfViewer | null;
  total: number;
};

export type MergeCalfSubmitResult = {
  improved: boolean;
  rank: number;
  total: number;
  bestScore: number;
  bestLevel: number;
  plays: number;
};

type StoredMergeCalfSubmitResult = MergeCalfSubmitResult & {
  analytics?: {
    comboHits: number[] | null;
    score: number;
    frames: number;
    merges: number[];
  };
};

export class MergeCalfScoreError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export function mergeCalfScoresEnabled() {
  return authEnabled() && Boolean(getDatabasePool());
}

type RankRow = { user_id: string; name: string; image: string | null; public_number: number; score: number; highest_level: number; updated_at: string; rank: number; plays: number };

function fingerprint(run: MergeCalfRun) {
  const fields = [
    run.runId, run.seed, run.profile, run.ruleVersion, run.score, run.highestLevel,
    run.frames, run.merges, run.clearGain, run.spent, run.drops, run.cleared, run.clearUses,
  ];
  // Keep fingerprints for legacy pending runs identical to the pre-analytics format.
  if (run.comboHits !== undefined) fields.push(run.comboHits);
  return createHash("sha256").update(JSON.stringify(fields)).digest("hex");
}

function publicResult(result: StoredMergeCalfSubmitResult): MergeCalfSubmitResult {
  const publicFields: StoredMergeCalfSubmitResult = { ...result };
  delete publicFields.analytics;
  return publicFields;
}

export async function submitMergeCalfScore(session: AccountSession, run: MergeCalfRun): Promise<MergeCalfSubmitResult> {
  const check = validateMergeCalfRun(run);
  if (!check.ok) throw new MergeCalfScoreError(check.message, 422);
  const pool = getDatabasePool();
  if (!pool) throw new MergeCalfScoreError("排行榜服务暂时不可用。", 503);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '10s'");
    // The account lock also serialises receipts for a reused run ID across profiles.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 42))", [`merge-calf:${session.user.id}`]);
    const hash = fingerprint(run);
    const receipt = await client.query<{ fingerprint: string; result: StoredMergeCalfSubmitResult }>(
      "SELECT fingerprint, result FROM merge_calf_score_submissions WHERE user_id = $1 AND run_id = $2",
      [session.user.id, run.runId],
    );
    if (receipt.rowCount) {
      if (receipt.rows[0].fingerprint !== hash) throw new MergeCalfScoreError("同一对局编号不能提交不同成绩。", 409);
      await client.query("COMMIT");
      return publicResult(receipt.rows[0].result);
    }
    const rate = await client.query<{ limited: boolean }>(
      `SELECT COUNT(*) >= $2 AS limited FROM merge_calf_score_submissions
       WHERE user_id = $1 AND created_at > clock_timestamp() - INTERVAL '1 minute'`,
      [session.user.id, MERGE_CALF_SUBMIT_LIMIT],
    );
    if (rate.rows[0].limited) throw new MergeCalfScoreError("提交太频繁，请稍后再试。", 429);
    const previous = await client.query<{ score: number }>(
      "SELECT score FROM merge_calf_scores WHERE user_id = $1 AND profile = $2 AND rule_version = $3",
      [session.user.id, run.profile, run.ruleVersion],
    );
    const improved = !previous.rowCount || run.score > previous.rows[0].score;
    const best = await client.query<{ score: number; highest_level: number; plays: number }>(
      `INSERT INTO merge_calf_scores AS current (user_id, score, highest_level, frames, merges, clear_gain, spent, seed, profile, rule_version, plays)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 1)
       ON CONFLICT (user_id, profile, rule_version) DO UPDATE SET
         score = GREATEST(current.score, EXCLUDED.score),
         highest_level = CASE WHEN EXCLUDED.score > current.score THEN EXCLUDED.highest_level ELSE current.highest_level END,
         frames = CASE WHEN EXCLUDED.score > current.score THEN EXCLUDED.frames ELSE current.frames END,
         merges = CASE WHEN EXCLUDED.score > current.score THEN EXCLUDED.merges ELSE current.merges END,
         clear_gain = CASE WHEN EXCLUDED.score > current.score THEN EXCLUDED.clear_gain ELSE current.clear_gain END,
         spent = CASE WHEN EXCLUDED.score > current.score THEN EXCLUDED.spent ELSE current.spent END,
         seed = CASE WHEN EXCLUDED.score > current.score THEN EXCLUDED.seed ELSE current.seed END,
         updated_at = CASE WHEN EXCLUDED.score > current.score THEN clock_timestamp() ELSE current.updated_at END,
         plays = current.plays + 1
       RETURNING score, highest_level, plays`,
      [session.user.id, run.score, run.highestLevel, run.frames, run.merges, run.clearGain, run.spent, run.seed, run.profile, run.ruleVersion],
    );
    const own = best.rows[0];
    // Compare timestamps entirely in PostgreSQL to preserve microsecond precision.
    const ranked = await client.query<{ rank: string; total: string }>(
      `SELECT (COUNT(*) FILTER (WHERE s.score > mine.score OR
                 (s.score = mine.score AND (s.updated_at, s.user_id) < (mine.updated_at, mine.user_id))) + 1)::text AS rank,
              COUNT(*)::text AS total
       FROM merge_calf_scores mine
       JOIN merge_calf_scores s ON s.profile = mine.profile AND s.rule_version = mine.rule_version
       JOIN auth_users a ON a.id = s.user_id AND NOT a.banned
       WHERE mine.user_id = $1 AND mine.profile = $2 AND mine.rule_version = $3`,
      [session.user.id, run.profile, run.ruleVersion],
    );
    const result = { improved, rank: Number(ranked.rows[0].rank), total: Number(ranked.rows[0].total), bestScore: own.score, bestLevel: own.highest_level, plays: own.plays };
    const storedResult: StoredMergeCalfSubmitResult = {
      ...result,
      analytics: {
        comboHits: run.comboHits ? [...run.comboHits] : null,
        score: run.score,
        frames: run.frames,
        merges: [...run.merges],
      },
    };
    await client.query(
      `INSERT INTO merge_calf_score_submissions (user_id, run_id, profile, rule_version, fingerprint, result)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [session.user.id, run.runId, run.profile, run.ruleVersion, hash, JSON.stringify(storedResult)],
    );
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function getMergeCalfLeaderboard(viewerId?: string): Promise<MergeCalfLeaderboard> {
  const pool = getDatabasePool();
  if (!pool) throw new MergeCalfScoreError("排行榜服务暂时不可用。", 503);
  // One SQL statement gives the top list, personal rank and total the same snapshot.
  // The personal rank counts preceding rows instead of sorting the entire board.
  const result = await pool.query<{ entries: RankRow[]; viewer: RankRow | null; total: string }>(
    `WITH eligible AS NOT MATERIALIZED (
       SELECT s.*, a.name, a.image, a.public_number FROM merge_calf_scores s
       JOIN auth_users a ON a.id = s.user_id AND NOT a.banned
       WHERE s.profile = $1 AND s.rule_version = $2
     ), top AS (
       SELECT * FROM eligible ORDER BY score DESC, updated_at ASC, user_id ASC LIMIT $3
     ), numbered AS (
       SELECT *, ROW_NUMBER() OVER (ORDER BY score DESC, updated_at ASC, user_id ASC)::integer AS rank FROM top
     ), own AS (
       SELECT mine.*, (SELECT COUNT(*) + 1 FROM eligible s WHERE s.score > mine.score OR
         (s.score = mine.score AND (s.updated_at, s.user_id) < (mine.updated_at, mine.user_id)))::integer AS rank
       FROM eligible mine WHERE mine.user_id = $4
     )
     SELECT COALESCE((SELECT jsonb_agg(to_jsonb(numbered) ORDER BY rank) FROM numbered), '[]'::jsonb) AS entries,
       (SELECT to_jsonb(own) FROM own) AS viewer, (SELECT COUNT(*)::text FROM eligible) AS total`,
    [DEFAULT_PROFILE.id, DEFAULT_PROFILE.version, MERGE_CALF_BOARD_LIMIT, viewerId ?? null],
  );
  const row = result.rows[0];
  return {
    entries: row.entries.map((entry) => ({
      rank: entry.rank, name: accountDisplayName(entry.name, entry.public_number), avatarUrl: entry.image,
      score: entry.score, highestLevel: entry.highest_level, updatedAt: entry.updated_at, viewer: entry.user_id === viewerId,
    })),
    viewer: row.viewer ? { rank: row.viewer.rank, score: row.viewer.score, highestLevel: row.viewer.highest_level, plays: row.viewer.plays, updatedAt: row.viewer.updated_at } : null,
    total: Number(row.total),
  };
}
