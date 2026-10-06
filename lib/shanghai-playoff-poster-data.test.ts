import { describe, expect, it } from "vitest";
import { derivePosterData, PosterTeamResolutionError } from "@/lib/shanghai-playoff-poster-data";
import { posterTestPicks, posterTestSeeds, posterTestTeams } from "@/lib/shanghai-playoff-poster-test-fixtures";

describe("derivePosterData", () => {
  it("maps the final four, finalists, and champion from saved bracket picks", () => {
    const result = derivePosterData({ seeds: posterTestSeeds, picks: posterTestPicks, teams: posterTestTeams });
    expect(result.semifinalists.map((team) => team.id)).toEqual(["nrg", "edg", "tl", "loud"]);
    expect(result.finalists.map((team) => team.id)).toEqual(["nrg", "edg"]);
    expect(result.champion.id).toBe("nrg");
    expect(result.semifinalists).toHaveLength(4);
    expect(result.finalists).toHaveLength(2);
    expect(result.champion.shortName).toBe("NRG");
    expect(result.champion.visual).toMatchObject({ logoScale: 0.94, logoTint: "#003f3d" });
  });

  it("rejects incomplete predictions", () => {
    const incomplete = { ...posterTestPicks };
    delete incomplete.GF;
    expect(() => derivePosterData({ seeds: posterTestSeeds, picks: incomplete, teams: posterTestTeams })).toThrow(/GF/);
  });

  it("reports the missing team ID", () => {
    expect(() => derivePosterData({ seeds: posterTestSeeds, picks: posterTestPicks, teams: posterTestTeams.filter((team) => team.id !== "nrg") }))
      .toThrow(PosterTeamResolutionError);
  });
});
