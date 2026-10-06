import { Trophy } from "lucide-react";
import { ShanghaiTeamMark } from "@/components/shanghai-prediction-shared";
import type { PredictionTeam } from "@/lib/shanghai-prediction-types";

export function PlayoffTeamBadge({ team, tier }: { team: PredictionTeam | undefined; tier: "final-four" | "finalist" | "champion" }) {
  const size = tier === "champion" ? 40 : tier === "finalist" ? 35 : 32;
  return <li className={`sh-playoff-summary-badge is-${tier}`}>
    <span className="sh-playoff-team-orb">
      {team ? <ShanghaiTeamMark team={team} size={size} /> : <span aria-hidden="true">?</span>}
      {tier === "champion" && <Trophy className="sh-playoff-summary-trophy" size={13} aria-hidden="true" />}
    </span>
    <strong>{team?.shortName ?? "TBD"}</strong>
  </li>;
}
