import type { PlayoffPicks, PlayoffSeeds } from "@/lib/shanghai-playoff-bracket";
import type { PredictionTeam } from "@/lib/shanghai-prediction-types";

export const posterTestSeeds: PlayoffSeeds = { T1: "nrg", T2: "g2", T3: "loud", T4: "100t", T5: "edg", T6: "prx", T7: "tl", T8: "vit" };
export const posterTestPicks: PlayoffPicks = {
  WB1: "nrg", WB2: "loud", WB3: "edg", WB4: "tl", LB1: "g2", LB2: "prx",
  WB5: "nrg", WB6: "edg", LB3: "tl", LB4: "loud", WB7: "nrg", LB5: "tl", LB6: "edg", GF: "nrg",
};
const teamFixtures = [
  ["NRG", "nrg.png"], ["G2", "g2.png"], ["LOUD", "loud.png"], ["100T", "100t.png"],
  ["EDG", "edg.png"], ["PRX", "prx-2026.png"], ["TL", "tl.png"], ["VIT", "vit.png"],
] as const;
export const posterTestTeams: PredictionTeam[] = Object.values(posterTestSeeds).map((id, index) => ({
  id: id!, name: teamFixtures[index][0], shortName: teamFixtures[index][0],
  logo: `/images/shanghai-2026/teams/${teamFixtures[index][1]}`,
}));
