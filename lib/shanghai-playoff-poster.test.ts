import { describe, expect, it } from "vitest";
import { writeFile } from "node:fs/promises";
import sharp from "sharp";
import { derivePosterData } from "@/lib/shanghai-playoff-poster-data";
import { POSTER_LAYOUT, POSTER_SIZE } from "@/lib/shanghai-playoff-poster-layout";
import { escapeSvgText, layoutTeamName, prepareTeamLogo, renderShanghaiPlayoffPoster } from "@/lib/shanghai-playoff-poster";
import { posterTestPicks, posterTestSeeds, posterTestTeams } from "@/lib/shanghai-playoff-poster-test-fixtures";

describe("Shanghai playoff poster renderer", () => {
  it("renders a 941 × 1672 PNG from the clean template and local test logos", async () => {
    const data = derivePosterData({ seeds: posterTestSeeds, picks: posterTestPicks, teams: posterTestTeams });
    const png = await renderShanghaiPlayoffPoster(data);
    if (process.env.SHANGHAI_POSTER_PREVIEW_PATH) await writeFile(process.env.SHANGHAI_POSTER_PREVIEW_PATH, png);
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(await sharp(png).metadata()).toMatchObject(POSTER_SIZE);
  });

  it("escapes all SVG special characters", () => {
    expect(escapeSvgText(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&apos;");
  });

  it("clears opaque black logo canvas and ignores remote logo URLs", async () => {
    const logo = await prepareTeamLogo({ id: "edg", name: "EDward Gaming", shortName: "EDG", logo: "/images/shanghai-2026/teams/edg.png", visual: { logoScale: 1.08 } }, POSTER_LAYOUT.semifinalists[0]);
    expect(logo).not.toBeNull();
    const corner = await sharp(logo!.input).ensureAlpha().extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer();
    expect(corner[3]).toBe(0);
    expect(await prepareTeamLogo({ id: "bad", name: "Bad", shortName: "BAD", logo: "https://example.com/logo.png" }, POSTER_LAYOUT.semifinalists[0])).toBeNull();
  });

  it("normalizes padded logos into the configured safe area", async () => {
    const logo = await prepareTeamLogo({ id: "tl", name: "Team Liquid", shortName: "TL", logo: "/images/shanghai-2026/teams/tl.png", visual: { logoScale: 0.92, logoOffsetY: -2 } }, POSTER_LAYOUT.finalists[0]);
    expect(logo).not.toBeNull();
    expect(logo!.width).toBeLessThanOrEqual(POSTER_LAYOUT.finalists[0].logoWidth);
    expect(logo!.height).toBeLessThanOrEqual(POSTER_LAYOUT.finalists[0].logoHeight);
    expect(logo!.offsetY).toBe(-2);
  });

  it("keeps short names on one line and wraps reusable long names to two lines", () => {
    const slot = POSTER_LAYOUT.semifinalists[0];
    expect(layoutTeamName({ id: "short", name: "EDG", shortName: "EDG", logo: "" }, slot).lines).toEqual(["EDG"]);
    expect(layoutTeamName({ id: "medium", name: "Paper Rex", shortName: "Paper Rex", logo: "" }, slot).lines).toEqual(["Paper Rex"]);
    const long = layoutTeamName({ id: "long", name: "Bilibili Gaming", shortName: "Bilibili Gaming", logo: "" }, slot);
    expect(long.lines).toEqual(["Bilibili", "Gaming"]);
    expect(long.fontSize).toBeGreaterThanOrEqual(slot.nameMinFontSize);
  });

  it("keeps the poster usable when a team has no logo", async () => {
    const teams = posterTestTeams.map((team) => team.id === "nrg" ? { ...team, logo: null } : team);
    const data = derivePosterData({ seeds: posterTestSeeds, picks: posterTestPicks, teams });
    expect(await sharp(await renderShanghaiPlayoffPoster(data)).metadata()).toMatchObject(POSTER_SIZE);
  });
});
