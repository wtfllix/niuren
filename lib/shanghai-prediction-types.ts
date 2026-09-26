export type TournamentPhase = "draft" | "open" | "locked" | "completed" | "archived";
export type TournamentMatchStatus = "scheduled" | "live" | "completed" | "cancelled";
export type PredictionStage = "group" | "quarterfinal" | "semifinal" | "final";
export type PredictionStageStatus = "upcoming" | "open" | "locked" | "scored";
export type CoinTier = "none" | "bronze" | "silver" | "gold" | "diamond";

export const SHANGHAI_FINAL_STAGE = "final" as const satisfies PredictionStage;
export const KNOCKOUT_RESULT_COUNTS = { quarterfinal: 4, semifinal: 2, final: 1 } as const satisfies Record<Exclude<PredictionStage, "group">, number>;

export type PredictionTeam = {
  id: string;
  name: string;
  shortName: string;
  logo: string | null;
};

export type PlayoffPredictionStatItem = { teamId: string; count: number };

export type PlayoffPredictionStats = {
  participantCount: number;
  finalFour: PlayoffPredictionStatItem[];
  grandFinalists: PlayoffPredictionStatItem[];
  champion: PlayoffPredictionStatItem[];
};

export type PredictionGroup = {
  id: string;
  name: string;
  participantCount: number;
  teams: PredictionTeam[];
  standings: { position: number; teamId: string }[];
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

export type KnockoutPrediction = {
  stage: Exclude<PredictionStage, "group">;
  teamIds: string[];
  updatedAt: string;
};

export type StageWindow = {
  stage: PredictionStage;
  name: string;
  predictionOpenAt: string | null;
  predictionLockAt: string | null;
  status: PredictionStageStatus;
  canModify: boolean;
};

export type ScoreBreakdown = {
  stage: PredictionStage;
  sourceId: string;
  teamId: string;
  score: number;
  reason: string;
};
