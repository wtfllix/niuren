import type {
  CoinTier,
  GroupPrediction,
  GroupResult,
  GroupScore,
  PredictionHit,
  PredictionStage,
  ScoreBreakdown,
} from "@/lib/shanghai-prediction-types";

export function calculateGroupPredictionScore(prediction: GroupPrediction, result: GroupResult): GroupScore {
  const qualified = new Set([result.undefeatedQualifiedTeamId, result.secondQualifiedTeamId]);
  const undefeatedHit: PredictionHit = prediction.undefeatedTeamId === result.undefeatedQualifiedTeamId
    ? "perfect"
    : qualified.has(prediction.undefeatedTeamId) ? "qualified" : "miss";
  const qualifiedHit: PredictionHit = qualified.has(prediction.qualifiedTeamId) ? "qualified" : "miss";
  return {
    groupId: prediction.groupId,
    score: (undefeatedHit === "perfect" ? 2 : undefeatedHit === "qualified" ? 1 : 0)
      + (qualifiedHit === "qualified" ? 1 : 0),
    undefeatedHit,
    qualifiedHit,
  };
}

function calculateKnockoutScore(predictedTeamIds: string[], resultTeamIds: string[], points: number) {
  const results = new Set(resultTeamIds);
  return predictedTeamIds.reduce((score, teamId) => score + (results.has(teamId) ? points : 0), 0);
}

export function calculateQuarterfinalScore(predictedTeamIds: string[], semifinalistTeamIds: string[]) {
  return calculateKnockoutScore(predictedTeamIds, semifinalistTeamIds, 2);
}

export function calculateSemifinalScore(predictedTeamIds: string[], finalistTeamIds: string[]) {
  return calculateKnockoutScore(predictedTeamIds, finalistTeamIds, 3);
}

export function calculateFinalScore(predictedTeamId: string | null, championTeamId: string | null) {
  return predictedTeamId && predictedTeamId === championTeamId ? 4 : 0;
}

export function getCoinTier(totalScore: number, participated: boolean): CoinTier {
  if (!participated) return "none";
  if (totalScore >= 27) return "diamond";
  if (totalScore >= 18) return "gold";
  if (totalScore >= 10) return "silver";
  return "bronze";
}

export function groupScoreBreakdowns(prediction: GroupPrediction, result: GroupResult): ScoreBreakdown[] {
  const qualified = new Set([result.undefeatedQualifiedTeamId, result.secondQualifiedTeamId]);
  const perfect = prediction.undefeatedTeamId === result.undefeatedQualifiedTeamId;
  const undefeatedQualified = qualified.has(prediction.undefeatedTeamId);
  const qualifiedHit = qualified.has(prediction.qualifiedTeamId);
  return [
    {
      stage: "group",
      sourceId: `${prediction.groupId}:undefeated`,
      teamId: prediction.undefeatedTeamId,
      score: perfect ? 2 : undefeatedQualified ? 1 : 0,
      reason: perfect ? "全胜晋级预测正确" : undefeatedQualified ? "预测为全胜晋级，实际普通晋级" : "预测队伍未晋级",
    },
    {
      stage: "group",
      sourceId: `${prediction.groupId}:qualified`,
      teamId: prediction.qualifiedTeamId,
      score: qualifiedHit ? 1 : 0,
      reason: qualifiedHit ? "成功晋级" : "预测队伍未晋级",
    },
  ];
}

export function knockoutScoreBreakdowns(
  stage: Exclude<PredictionStage, "group">,
  predictedTeamIds: string[],
  resultTeamIds: string[],
): ScoreBreakdown[] {
  const points = stage === "quarterfinal" ? 2 : stage === "semifinal" ? 3 : 4;
  const results = new Set(resultTeamIds);
  return predictedTeamIds.map((teamId) => ({
    stage,
    sourceId: teamId,
    teamId,
    score: results.has(teamId) ? points : 0,
    reason: results.has(teamId)
      ? stage === "final" ? "冠军预测正确" : "晋级预测正确"
      : stage === "final" ? "冠军预测错误" : "预测队伍未晋级",
  }));
}

// Compatibility for the existing Shanghai page and its tests.
export const scoreGroup = calculateGroupPredictionScore;
