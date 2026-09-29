import {
  deriveScoringSets,
  validateCompleteBracket,
  type PlayoffPicks,
  type PlayoffSeeds,
} from "@/lib/shanghai-playoff-bracket";
import type { PredictionTeam } from "@/lib/shanghai-prediction-types";
import { POSTER_TEAM_VISUAL_CONFIG, type TeamVisualConfig } from "@/lib/shanghai-playoff-poster-layout";

export type PosterTeam = {
  id: string;
  name: string;
  shortName: string;
  logo: string;
  visual?: TeamVisualConfig;
};

export type PlayoffPosterData = {
  semifinalists: PosterTeam[];
  finalists: PosterTeam[];
  champion: PosterTeam;
};

export class PosterTeamResolutionError extends Error {
  constructor(public teamId: string) {
    super(`上海淘汰赛海报无法解析战队：${teamId}`);
  }
}

export function derivePosterData(input: {
  seeds: PlayoffSeeds;
  picks: PlayoffPicks;
  teams: readonly PredictionTeam[];
}): PlayoffPosterData {
  const sets = deriveScoringSets(validateCompleteBracket(input));
  const { finalFour, grandFinalists, champion } = sets;
  if (finalFour.length !== 4 || grandFinalists.length !== 2 || champion.length !== 1 ||
      grandFinalists.some((id) => !finalFour.includes(id)) || !grandFinalists.includes(champion[0])) {
    throw new Error("淘汰赛预测无法派生完整且一致的海报结果。");
  }

  const byId = new Map(input.teams.map((team) => [team.id, team]));
  const posterTeam = (id: string): PosterTeam => {
    const team = byId.get(id);
    if (!team) throw new PosterTeamResolutionError(id);
    const shortName = team.shortName?.trim() || team.name.trim();
    if (!shortName) throw new PosterTeamResolutionError(id);
    return { id: team.id, name: team.name, shortName, logo: team.logo ?? "", visual: POSTER_TEAM_VISUAL_CONFIG[team.id] };
  };
  return {
    semifinalists: finalFour.map(posterTeam),
    finalists: grandFinalists.map(posterTeam),
    champion: posterTeam(champion[0]),
  };
}
