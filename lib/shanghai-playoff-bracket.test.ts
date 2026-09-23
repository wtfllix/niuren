import { describe, expect, it } from "vitest";
import {
  deriveScoringSets,
  getDescendantMatches,
  getDirectConsumers,
  resolveBracket,
  sanitizeBracketPicks,
  validateCompleteBracket,
  validatePartialResults,
  type PlayoffPicks,
  type PlayoffSeeds,
} from "@/lib/shanghai-playoff-bracket";

const seeds: PlayoffSeeds = { T1: "a", T2: "b", T3: "c", T4: "d", T5: "e", T6: "f", T7: "g", T8: "h" };
const picks: PlayoffPicks = {
  WB1: "a", WB2: "c", WB3: "e", WB4: "g",
  LB1: "b", LB2: "f", WB5: "a", WB6: "e",
  LB3: "g", LB4: "c", WB7: "a", LB5: "g", LB6: "e", GF: "a",
};

describe("Shanghai playoff bracket", () => {
  it("derives direct consumers and descendants from bracket sources", () => {
    expect(getDirectConsumers("WB1")).toEqual(["WB5", "LB1"]);
    expect(getDirectConsumers("WB5")).toEqual(["WB7", "LB4"]);
    expect(getDirectConsumers("WB7")).toEqual(["GF", "LB6"]);
    expect(getDirectConsumers("LB5")).toEqual(["LB6"]);
    expect(getDirectConsumers("LB6")).toEqual(["GF"]);
    expect(getDirectConsumers("GF")).toEqual([]);
    expect(new Set(getDescendantMatches("WB1"))).toEqual(new Set(["WB5", "LB1", "WB7", "LB3", "LB4", "LB5", "LB6", "GF"]));
  });

  it("maps all eight seeds into WB1-WB4", () => {
    expect(resolveBracket({ seeds, picks: {} }).slice(0, 4)).toEqual([
      { matchKey: "WB1", teamA: "a", teamB: "b", winner: null },
      { matchKey: "WB2", teamA: "c", teamB: "d", winner: null },
      { matchKey: "WB3", teamA: "e", teamB: "f", winner: null },
      { matchKey: "WB4", teamA: "g", teamB: "h", winner: null },
    ]);
  });

  it("routes winners and losers through the complete 14-match topology", () => {
    const resolved = validateCompleteBracket({ seeds, picks });
    expect(resolved).toHaveLength(14);
    expect(resolved.find((match) => match.matchKey === "WB5")).toMatchObject({ teamA: "a", teamB: "c" });
    expect(resolved.find((match) => match.matchKey === "LB1")).toMatchObject({ teamA: "b", teamB: "d" });
    expect(resolved.find((match) => match.matchKey === "LB3")).toMatchObject({ teamA: "b", teamB: "g" });
    expect(resolved.find((match) => match.matchKey === "GF")).toMatchObject({ teamA: "a", teamB: "e", winner: "a" });
  });

  it("rejects an illegal winner and a missing match", () => {
    expect(() => validateCompleteBracket({ seeds, picks: { ...picks, LB5: "h" } })).toThrow(/LB5/);
    const missing = { ...picks };
    delete missing.GF;
    expect(() => validateCompleteBracket({ seeds, picks: missing })).toThrow(/GF/);
  });

  it("invalidates stale downstream picks after an upstream change", () => {
    const sanitized = sanitizeBracketPicks({ seeds, picks: { ...picks, WB1: "b" } });
    expect(sanitized.WB1).toBe("b");
    expect(sanitized.WB5).toBeUndefined();
    expect(sanitized.LB1).toBeUndefined();
    expect(sanitized.GF).toBeUndefined();
  });

  it("allows partial actual results but rejects an unresolved downstream result", () => {
    expect(validatePartialResults({ seeds, results: { WB1: "a" } }).find((match) => match.matchKey === "WB1")?.winner).toBe("a");
    expect(() => validatePartialResults({ seeds, results: { WB5: "a" } })).toThrow(/WB5/);
  });

  it("derives the true last-four field, grand finalists, and champion", () => {
    const sets = deriveScoringSets(validateCompleteBracket({ seeds, picks }));
    expect(new Set(sets.finalFour)).toEqual(new Set(["a", "e", "g", "c"]));
    expect(new Set(sets.grandFinalists)).toEqual(new Set(["a", "e"]));
    expect(sets.champion).toEqual(["a"]);
  });
});
