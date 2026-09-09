export type TournamentPhase = "draft" | "open" | "locked" | "completed" | "archived";
export type TournamentMatchStatus = "scheduled" | "live" | "completed" | "cancelled";

export type PredictionTeam = {
  id: string;
  name: string;
  shortName: string;
  logo: string | null;
};

export type PredictionGroup = {
  id: string;
  name: string;
  participantCount: number;
  teams: PredictionTeam[];
};

export type TournamentMatch = {
  id: string;
  stage: string;
  startsAt: string | null;
  status: TournamentMatchStatus;
  teamAScore: number | null;
  teamBScore: number | null;
  bestOf: 1 | 3 | 5;
  teamA: PredictionTeam | null;
  teamB: PredictionTeam | null;
};

export type GroupPrediction = {
  groupId: string;
  undefeatedTeamId: string;
  qualifiedTeamId: string;
  updatedAt: string;
};

export type GroupResult = {
  groupId: string;
  undefeatedQualifiedTeamId: string;
  secondQualifiedTeamId: string;
};

export type PredictionHit = "perfect" | "qualified" | "miss";

export type GroupScore = {
  groupId: string;
  score: number;
  undefeatedHit: PredictionHit;
  qualifiedHit: PredictionHit;
};

export function scoreGroup(prediction: GroupPrediction, result: GroupResult): GroupScore {
  const qualified = new Set([result.undefeatedQualifiedTeamId, result.secondQualifiedTeamId]);
  const undefeatedHit: PredictionHit = prediction.undefeatedTeamId === result.undefeatedQualifiedTeamId
    ? "perfect"
    : qualified.has(prediction.undefeatedTeamId) ? "qualified" : "miss";
  const qualifiedHit: PredictionHit = qualified.has(prediction.qualifiedTeamId) ? "qualified" : "miss";
  return {
    groupId: prediction.groupId,
    score: (undefeatedHit === "perfect" ? 2 : undefeatedHit === "qualified" ? 1 : 0) + (qualifiedHit === "qualified" ? 1 : 0),
    undefeatedHit,
    qualifiedHit,
  };
}
