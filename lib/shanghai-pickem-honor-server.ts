import "server-only";
import type { PoolClient } from "pg";
import { grantUserHonor } from "@/lib/account-honor-server";
import type { AccountHonorId } from "@/lib/account-honors";
import { getCoinTier } from "@/lib/prediction-scoring";
import { KNOCKOUT_RESULT_COUNTS, SHANGHAI_FINAL_STAGE } from "@/lib/shanghai-prediction-types";
import type { CoinTier, PredictionStage } from "@/lib/shanghai-prediction-types";

export const SHANGHAI_2026_TOURNAMENT_ID = "champions-shanghai-2026";
const source = "shanghai_2026_pickem";
const bronzeHonorId = "shanghai_pickem_bronze" as const;

const honorsByTier: Record<CoinTier, AccountHonorId[]> = {
  none: [],
  bronze: [bronzeHonorId],
  silver: [bronzeHonorId, "shanghai_pickem_silver"],
  gold: [bronzeHonorId, "shanghai_pickem_silver", "shanghai_pickem_gold"],
  diamond: [bronzeHonorId, "shanghai_pickem_silver", "shanghai_pickem_gold", "shanghai_pickem_diamond"],
};

export function shanghaiPickemHonorIds(totalScore: number, participated: boolean, championCorrect: boolean): AccountHonorId[] {
  const tier = getCoinTier(totalScore, participated);
  return honorsByTier[tier].filter((honorId) => honorId !== "shanghai_pickem_diamond" || championCorrect);
}

async function grantHonors(client: PoolClient, userId: string, tournamentId: string, honorIdsToGrant: AccountHonorId[], stage?: PredictionStage) {
  const newHonors: AccountHonorId[] = [];
  for (const honorId of honorIdsToGrant) {
    const result = await grantUserHonor({
      userId,
      honorId,
      source,
      metadata: stage ? { tournamentId, firstParticipationStage: stage } : { tournamentId },
      database: client,
    });
    if (result.granted) newHonors.push(honorId);
  }
  return newHonors;
}

// Call only after a prediction has been persisted on this same transaction client.
export async function evaluateShanghaiPickemParticipationHonors({
  client,
  userId,
  tournamentId,
  stage,
}: {
  client: PoolClient;
  userId: string;
  tournamentId: string;
  stage: PredictionStage;
}) {
  if (tournamentId !== SHANGHAI_2026_TOURNAMENT_ID) return { newHonors: [] as AccountHonorId[] };
  const newHonors = await grantHonors(client, userId, tournamentId, [bronzeHonorId], stage);
  return { newHonors };
}

// The score UPSERT and these grants must use the same transaction client.
export async function evaluateShanghaiPickemFinalHonors({
  client,
  userId,
  tournamentId,
  totalScore,
  participated,
}: {
  client: PoolClient;
  userId: string;
  tournamentId: string;
  totalScore: number;
  participated: boolean;
}) {
  if (tournamentId !== SHANGHAI_2026_TOURNAMENT_ID || !participated) {
    return { finalResultComplete: false, championCorrect: false, honorIdsToGrant: [] as AccountHonorId[], newHonors: [] as AccountHonorId[] };
  }

  const finalResult = await client.query<{ result_count: number; champion_team_id: string | null }>(
    `SELECT COUNT(result.team_id)::integer AS result_count,MIN(result.team_id) AS champion_team_id
     FROM prediction_stages stage
     LEFT JOIN knockout_results result ON result.tournament_id=stage.tournament_id AND result.stage=stage.stage AND result.qualified
     WHERE stage.tournament_id=$1 AND stage.stage=$2
     GROUP BY stage.tournament_id,stage.stage`,
    [tournamentId, SHANGHAI_FINAL_STAGE],
  );
  const finalResultComplete = finalResult.rows.length === 1
    && finalResult.rows[0].result_count === KNOCKOUT_RESULT_COUNTS[SHANGHAI_FINAL_STAGE];
  if (!finalResultComplete) {
    return { finalResultComplete: false, championCorrect: false, honorIdsToGrant: [] as AccountHonorId[], newHonors: [] as AccountHonorId[] };
  }

  const prediction = await client.query<{ team_id: string }>(
    "SELECT team_id FROM knockout_predictions WHERE tournament_id=$1 AND user_id=$2 AND stage=$3",
    [tournamentId, userId, SHANGHAI_FINAL_STAGE],
  );
  const championCorrect = prediction.rows.length === 1 && prediction.rows[0].team_id === finalResult.rows[0].champion_team_id;
  const honorIdsToGrant = shanghaiPickemHonorIds(totalScore, participated, championCorrect);
  const newHonors = await grantHonors(client, userId, tournamentId, honorIdsToGrant);
  return { finalResultComplete, championCorrect, honorIdsToGrant, newHonors };
}
