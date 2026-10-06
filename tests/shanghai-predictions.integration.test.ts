import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { createHash } from "node:crypto";
import EmbeddedPostgres from "embedded-postgres";
import { NextRequest } from "next/server";
import type { Pool } from "pg";
import { deriveScoringSets, resolveBracket, sanitizeBracketPicks, SHANGHAI_PLAYOFF_BRACKET, type PlayoffPicks, type PlayoffSeeds } from "@/lib/shanghai-playoff-bracket";
import type { PlayoffPredictionStats } from "@/lib/shanghai-prediction-types";

vi.mock("@/lib/account-server", () => {
  class AccountError extends Error { constructor(message: string, public status = 400) { super(message); } }
  const session = { user: { id: "a".repeat(64), email: "player@example.com", banned: false }, session: { id: "prediction-session" } };
  return {
    AccountError,
    accountSession: async (headers: Headers) => headers.get("cookie")?.includes("prediction-session=1") ? session : null,
    requireAccount: async (headers: Headers) => {
      if (!headers.get("cookie")?.includes("prediction-session=1")) throw new AccountError("请先登录。", 401);
      return session;
    },
  };
});

let postgres: EmbeddedPostgres;
let pool: Pool;
let predictionRoute: typeof import("@/app/api/v1/tournaments/shanghai-2026/predictions/route");
let publicRoute: typeof import("@/app/api/v1/tournaments/shanghai-2026/route");
let myPredictionsRoute: typeof import("@/app/api/v1/tournaments/shanghai-2026/predictions/me/route");
let groupPredictionRoute: typeof import("@/app/api/v1/tournaments/shanghai-2026/predictions/groups/[groupId]/route");
let knockoutPredictionRoute: typeof import("@/app/api/v1/tournaments/shanghai-2026/predictions/[stage]/route");
let scoreRoute: typeof import("@/app/api/v1/tournaments/shanghai-2026/score/me/route");
let playoffsRoute: typeof import("@/app/api/v1/tournaments/shanghai-2026/playoffs/route");
let playoffStatsRoute: typeof import("@/app/api/v1/tournaments/shanghai-2026/playoffs/stats/route");
let playoffPredictionRoute: typeof import("@/app/api/v1/tournaments/shanghai-2026/predictions/playoffs/route");
let serverApi: typeof import("@/lib/shanghai-prediction-server");
let playoffServerApi: typeof import("@/lib/shanghai-playoff-server");
let honorApi: typeof import("@/lib/shanghai-pickem-honor-server");
const userId = "a".repeat(64);
const tournamentId = "champions-shanghai-2026";
const pickemHonorIds = [
  "shanghai_pickem_bronze",
  "shanghai_pickem_silver",
  "shanghai_pickem_gold",
  "shanghai_pickem_diamond",
];

async function ownedPickemHonors() {
  const result = await pool.query<{ honor_id: string }>(
    "SELECT honor_id FROM user_honors WHERE user_id=$1 AND honor_id=ANY($2::text[]) ORDER BY honor_id",
    [userId, pickemHonorIds],
  );
  return result.rows.map((row) => row.honor_id).sort();
}

async function seedFinalScore({
  groupScore,
  quarterfinalHits = 0,
  semifinalHits = 0,
  championCorrect = false,
  finalResultComplete = true,
}: {
  groupScore: number;
  quarterfinalHits?: number;
  semifinalHits?: number;
  championCorrect?: boolean;
  finalResultComplete?: boolean;
}) {
  let remaining = groupScore;
  for (const group of groups) {
    for (const [index, teamId] of group.teamIds.entries()) {
      await pool.query(
        "INSERT INTO tournament_group_teams (tournament_id,group_id,team_id,display_order) VALUES ($1,$2,$3,$4)",
        [tournamentId, group.groupId, teamId, index + 1],
      );
    }
    const points = Math.min(3, remaining);
    remaining -= points;
    const [first, second, third, fourth] = group.teamIds;
    const selected = points === 3 ? [first, second]
      : points === 2 ? [second, first]
      : points === 1 ? [third, second] : [third, fourth];
    await pool.query(
      "INSERT INTO group_predictions (user_id,tournament_id,group_id,undefeated_team_id,qualified_team_id) VALUES ($1,$2,$3,$4,$5)",
      [userId, tournamentId, group.groupId, ...selected],
    );
    await pool.query(
      "INSERT INTO group_results (group_id,tournament_id,undefeated_qualified_team_id,second_qualified_team_id,updated_by) VALUES ($1,$2,$3,$4,'test-admin')",
      [group.groupId, tournamentId, first, second],
    );
  }

  const semifinalists = ["nrg", "vit", "prx", "jdg"];
  const quarterfinalMisses = ["g2", "fut", "ns", "xlg"];
  const quarterfinalPicks = [...semifinalists.slice(0, quarterfinalHits), ...quarterfinalMisses.slice(0, 4 - quarterfinalHits)];
  const finalists = ["nrg", "vit"];
  const semifinalMisses = ["prx", "jdg"];
  const semifinalPicks = [...finalists.slice(0, semifinalHits), ...semifinalMisses.slice(0, 2 - semifinalHits)];
  for (const [stage, selected] of [["quarterfinal", quarterfinalPicks], ["semifinal", semifinalPicks]] as const) {
    for (const [index, teamId] of selected.entries()) {
      await pool.query(
        "INSERT INTO knockout_predictions (user_id,tournament_id,stage,slot,team_id) VALUES ($1,$2,$3,$4,$5)",
        [userId, tournamentId, stage, index + 1, teamId],
      );
    }
  }
  for (const [stage, selected] of [["quarterfinal", semifinalists], ["semifinal", finalists]] as const) {
    for (const teamId of selected) {
      await pool.query(
        "INSERT INTO knockout_results (tournament_id,stage,team_id,updated_by) VALUES ($1,$2,$3,'test-admin')",
        [tournamentId, stage, teamId],
      );
    }
  }
  await pool.query(
    "INSERT INTO knockout_predictions (user_id,tournament_id,stage,slot,team_id) VALUES ($1,'champions-shanghai-2026','final',1,$2)",
    [userId, championCorrect ? "nrg" : "vit"],
  );
  if (finalResultComplete) {
    await pool.query(
      "INSERT INTO knockout_results (tournament_id,stage,team_id,updated_by) VALUES ($1,'final','nrg','test-admin')",
      [tournamentId],
    );
  }
}

async function unusedPort() {
  const server = createServer();
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const port = (server.address() as { port: number }).port;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

function request(path: string, body?: object, cookie = "") {
  return new NextRequest(`http://localhost:3000${path}`, {
    method: body ? "POST" : "GET",
    headers: { origin: "http://localhost:3000", "content-type": "application/json", "x-real-ip": "127.0.0.1", cookie },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

function putRequest(path: string, body: object, cookie = "") {
  return new NextRequest(`http://localhost:3000${path}`, {
    method: "PUT",
    headers: { origin: "http://localhost:3000", "content-type": "application/json", "x-real-ip": "127.0.0.1", cookie },
    body: JSON.stringify(body),
  });
}

function completePlayoffPicks(seeds: PlayoffSeeds, initial: PlayoffPicks = {}) {
  let picks = sanitizeBracketPicks({ seeds, picks: initial });
  for (const definition of SHANGHAI_PLAYOFF_BRACKET) {
    const match = resolveBracket({ seeds, picks }).find((item) => item.matchKey === definition.matchKey)!;
    if (!picks[definition.matchKey]) picks = { ...picks, [definition.matchKey]: match.teamA! };
  }
  return picks;
}

async function writePlayoffPicks(user: string, picks: PlayoffPicks) {
  await pool.query("DELETE FROM playoff_match_predictions WHERE tournament_id=$1 AND user_id=$2", [tournamentId, user]);
  for (const definition of SHANGHAI_PLAYOFF_BRACKET) await pool.query(
    "INSERT INTO playoff_match_predictions (user_id,tournament_id,match_key,winner_team_id) VALUES ($1,$2,$3,$4)",
    [user, tournamentId, definition.matchKey, picks[definition.matchKey]],
  );
}

const groups = ["a", "b", "c", "d"].map((name, index) => ({
  groupId: `champions-shanghai-2026-${name}`,
  teamIds: ["nrg", "g2", "loud", "100t", "vit", "fut", "tl", "kc", "prx", "ns", "ge", "t1", "jdg", "xlg", "tyl", "edg"].slice(index * 4, index * 4 + 4),
}));

async function openTournament() {
  await serverApi.saveTournamentConfiguration("shanghai-2026", "test-admin", new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), groups);
  await serverApi.publishTournament("shanghai-2026", "test-admin");
}

async function seedPerfectGroupsAndPlayoffSeeds() {
  const cookie = "prediction-session=1";
  for (const group of groups) {
    expect((await predictionRoute.POST(request("/api/v1/tournaments/shanghai-2026/predictions", {
      groupId: group.groupId,
      undefeatedTeamId: group.teamIds[0],
      qualifiedTeamId: group.teamIds[1],
    }, cookie))).status).toBe(200);
    await pool.query(
      `INSERT INTO group_results (group_id,tournament_id,undefeated_qualified_team_id,second_qualified_team_id,updated_by)
       VALUES ($1,$2,$3,$4,'test-admin')`,
      [group.groupId, tournamentId, group.teamIds[0], group.teamIds[1]],
    );
  }
  const qualified = groups.flatMap((group) => group.teamIds.slice(0, 2));
  const playoffSeeds = Object.fromEntries(qualified.map((teamId, index) => [`T${index + 1}`, teamId])) as Record<`T${1|2|3|4|5|6|7|8}`, string>;
  await playoffServerApi.savePlayoffSeeds("shanghai-2026", "player@example.com", playoffSeeds);
  return playoffSeeds;
}

async function prepareLockedPlayoffs() {
  await openTournament();
  const playoffSeeds = await seedPerfectGroupsAndPlayoffSeeds();
  await serverApi.savePredictionStageWindow(
    "shanghai-2026",
    "quarterfinal",
    new Date(Date.now() - 120_000).toISOString(),
    new Date(Date.now() - 60_000).toISOString(),
  );
  return playoffSeeds;
}

async function saveActualResult(matchKey: keyof PlayoffPicks, winnerTeamId: string) {
  return playoffServerApi.savePlayoffMatchResult("shanghai-2026", "player@example.com", { matchKey, winnerTeamId });
}

beforeAll(async () => {
  const port = await unusedPort();
  postgres = new EmbeddedPostgres({ databaseDir: await mkdtemp(join(tmpdir(), "niuren-shanghai-")), port, user: "postgres", password: "test-only-password", persistent: false, onLog: () => {}, onError: () => {} });
  await postgres.initialise(); await postgres.start();
  vi.stubEnv("AUTH_ENABLED", "true");
  vi.stubEnv("DATABASE_URL", `postgresql://postgres:test-only-password@127.0.0.1:${port}/postgres`);
  const database = await import("@/lib/database"); pool = database.getDatabasePool()!;
  for (const file of (await readdir("deploy/postgres")).filter((name) => name.endsWith(".sql")).sort()) await pool.query(await readFile(join("deploy/postgres", file), "utf8"));
  predictionRoute = await import("@/app/api/v1/tournaments/shanghai-2026/predictions/route");
  publicRoute = await import("@/app/api/v1/tournaments/shanghai-2026/route");
  myPredictionsRoute = await import("@/app/api/v1/tournaments/shanghai-2026/predictions/me/route");
  groupPredictionRoute = await import("@/app/api/v1/tournaments/shanghai-2026/predictions/groups/[groupId]/route");
  knockoutPredictionRoute = await import("@/app/api/v1/tournaments/shanghai-2026/predictions/[stage]/route");
  scoreRoute = await import("@/app/api/v1/tournaments/shanghai-2026/score/me/route");
  playoffsRoute = await import("@/app/api/v1/tournaments/shanghai-2026/playoffs/route");
  playoffStatsRoute = await import("@/app/api/v1/tournaments/shanghai-2026/playoffs/stats/route");
  playoffPredictionRoute = await import("@/app/api/v1/tournaments/shanghai-2026/predictions/playoffs/route");
  serverApi = await import("@/lib/shanghai-prediction-server");
  playoffServerApi = await import("@/lib/shanghai-playoff-server");
  honorApi = await import("@/lib/shanghai-pickem-honor-server");
}, 60000);

beforeEach(async () => {
  await pool.query("TRUNCATE playoff_match_results, playoff_match_predictions, playoff_bracket_seeds, auth_identity_ids, user_honor_display, user_honors, score_breakdowns, user_event_scores, knockout_results, knockout_predictions, group_results, group_predictions, tournament_matches RESTART IDENTITY CASCADE");
  await pool.query("DELETE FROM tournament_group_teams WHERE tournament_id='champions-shanghai-2026'");
  await pool.query("UPDATE tournaments SET status='draft',prediction_lock_at=NULL,updated_by=NULL WHERE id='champions-shanghai-2026'");
  await pool.query("UPDATE prediction_stages SET prediction_open_at=NULL,prediction_lock_at=NULL,status='upcoming' WHERE tournament_id='champions-shanghai-2026'");
  const interactionHash = createHash("sha256").update(`account:${userId}`).digest("hex");
  await pool.query("INSERT INTO auth_identity_ids (id) VALUES ($1)", [userId]);
  await pool.query(`INSERT INTO auth_users (id,name,email,"emailVerified","interactionHash") VALUES ($1,'Player','player@example.com',TRUE,$2)`, [userId, interactionHash]);
  await pool.query(`INSERT INTO auth_sessions (id,"expiresAt",token,"userId") VALUES ('prediction-session',NOW()+INTERVAL '1 day','prediction-token',$1)`, [userId]);
});

afterAll(async () => { await pool?.end(); global.niurenDatabasePool = undefined; await new Promise((resolve) => setTimeout(resolve, 100)); await postgres?.stop(); vi.unstubAllEnvs(); }, 30000);

describe("Champions Shanghai prediction persistence", () => {
  it("lets guests browse the draft but rejects writes", async () => {
    const browse = await publicRoute.GET(request("/api/v1/tournaments/shanghai-2026"));
    expect(browse.status).toBe(200);
    expect(await browse.json()).toMatchObject({ authenticated: false, tournament: { phase: "draft" }, participantCount: 0 });
    const save = await predictionRoute.POST(request("/api/v1/tournaments/shanghai-2026/predictions", { groupId: groups[0].groupId, undefeatedTeamId: "nrg", qualifiedTeamId: "g2" }));
    expect(save.status).toBe(401);
    expect((await myPredictionsRoute.GET(request("/api/v1/tournaments/shanghai-2026/predictions/me"))).status).toBe(401);
    expect((await scoreRoute.GET(request("/api/v1/tournaments/shanghai-2026/score/me"))).status).toBe(401);
    const groupSave = await groupPredictionRoute.PUT(
      request(`/api/v1/tournaments/shanghai-2026/predictions/groups/${groups[0].groupId}`, { undefeatedTeamId: "nrg", qualifiedTeamId: "g2" }),
      { params: Promise.resolve({ groupId: groups[0].groupId }) },
    );
    expect(groupSave.status).toBe(401);
  });

  it("upserts one prediction per account and keeps participation counts distinct", async () => {
    await openTournament();
    const cookie = "prediction-session=1";
    const first = await predictionRoute.POST(request("/api/v1/tournaments/shanghai-2026/predictions", { groupId: groups[0].groupId, undefeatedTeamId: "nrg", qualifiedTeamId: "g2" }, cookie));
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ newHonors: ["shanghai_pickem_bronze"] });
    const changed = await predictionRoute.POST(request("/api/v1/tournaments/shanghai-2026/predictions", { groupId: groups[0].groupId, undefeatedTeamId: "g2", qualifiedTeamId: "nrg" }, cookie));
    expect(changed.status).toBe(200);
    expect(await changed.json()).toMatchObject({ newHonors: [] });
    expect(await ownedPickemHonors()).toEqual(["shanghai_pickem_bronze"]);
    expect((await pool.query("SELECT source,metadata FROM user_honors WHERE user_id=$1 AND honor_id='shanghai_pickem_bronze'", [userId])).rows[0])
      .toEqual({ source: "shanghai_2026_pickem", metadata: { tournamentId, firstParticipationStage: "group" } });
    expect((await pool.query("SELECT * FROM group_predictions")).rows).toHaveLength(1);
    const data = await (await publicRoute.GET(request("/api/v1/tournaments/shanghai-2026", undefined, cookie))).json();
    expect(data).toMatchObject({ participantCount: 1, myPredictions: [{ undefeatedTeamId: "g2", qualifiedTeamId: "nrg" }] });
    expect(data.groups[0].participantCount).toBe(1);
    expect(data.predictionStats[0]).toMatchObject({ groupId: groups[0].groupId, participantCount: 1 });
    expect(data.predictionStats[0].teams).toHaveLength(4);
    expect(data.predictionStats[0].teams.find((team: { teamId: string }) => team.teamId === "nrg")).toMatchObject({ undefeatedCount: 0, qualifiedCount: 1 });
    expect(data.predictionStats[0].teams.find((team: { teamId: string }) => team.teamId === "g2")).toMatchObject({ undefeatedCount: 1, qualifiedCount: 0 });
  });

  it("serializes concurrent submissions and rechecks a revoked session inside the transaction", async () => {
    await openTournament();
    const cookie = "prediction-session=1";
    const responses = await Promise.all(["g2", "loud", "100t"].map((qualifiedTeamId) => predictionRoute.POST(request(
      "/api/v1/tournaments/shanghai-2026/predictions",
      { groupId: groups[0].groupId, undefeatedTeamId: "nrg", qualifiedTeamId },
      cookie,
    ))));
    expect(responses.every((response) => response.status === 200)).toBe(true);
    expect((await pool.query("SELECT * FROM group_predictions")).rows).toHaveLength(1);
    await pool.query("DELETE FROM auth_sessions WHERE id='prediction-session'");
    const revoked = await predictionRoute.POST(request(
      "/api/v1/tournaments/shanghai-2026/predictions",
      { groupId: groups[1].groupId, undefeatedTeamId: "vit", qualifiedTeamId: "fut" },
      cookie,
    ));
    expect(revoked.status).toBe(401);
    expect((await pool.query("SELECT * FROM group_predictions")).rows).toHaveLength(1);
  });

  it("freezes group membership after participation and accepts results only after the deadline", async () => {
    await openTournament();
    const cookie = "prediction-session=1";
    await predictionRoute.POST(request("/api/v1/tournaments/shanghai-2026/predictions", { groupId: groups[0].groupId, undefeatedTeamId: "nrg", qualifiedTeamId: "g2" }, cookie));
    const changedGroups = groups.map((group) => ({ ...group, teamIds: [...group.teamIds] }));
    [changedGroups[0].teamIds[0], changedGroups[1].teamIds[0]] = [changedGroups[1].teamIds[0], changedGroups[0].teamIds[0]];
    await expect(serverApi.saveTournamentConfiguration("shanghai-2026", "test-admin", new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(), changedGroups)).rejects.toMatchObject({ status: 409 });
    await expect(serverApi.saveGroupResult("shanghai-2026", "test-admin", { groupId: groups[0].groupId, undefeatedTeamId: "nrg", secondTeamId: "g2" })).rejects.toMatchObject({ status: 409 });
  });

  it("can apply the idempotent migration again without changing the seed", async () => {
    await pool.query(await readFile("deploy/postgres/014-champions-shanghai-predictions.sql", "utf8"));
    await pool.query(await readFile("deploy/postgres/015-tournament-match-undecided-times.sql", "utf8"));
    await pool.query(await readFile("deploy/postgres/016-tournament-match-scores.sql", "utf8"));
    await pool.query(await readFile("deploy/postgres/017-champions-prediction-scoring.sql", "utf8"));
    await pool.query(await readFile("deploy/postgres/018-champions-group-standings.sql", "utf8"));
    await pool.query(await readFile("deploy/postgres/019-champions-coin-thresholds.sql", "utf8"));
    expect((await pool.query("SELECT COUNT(*)::integer AS count FROM teams")).rows[0].count).toBe(16);
    expect((await pool.query("SELECT COUNT(*)::integer AS count FROM tournament_groups WHERE tournament_id='champions-shanghai-2026'")).rows[0].count).toBe(4);
    expect((await pool.query("SELECT to_regclass('public.tournament_matches') AS table_name")).rows[0].table_name).toBe("tournament_matches");
    expect((await pool.query("SELECT is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name='tournament_matches' AND column_name='starts_at'")).rows[0].is_nullable).toBe("YES");
    expect((await pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='tournament_matches' AND column_name IN ('status','team_a_score','team_b_score') ORDER BY column_name")).rows.map((row) => row.column_name)).toEqual(["status", "team_a_score", "team_b_score"]);
    expect((await pool.query("SELECT to_regclass('public.user_event_scores') AS table_name")).rows[0].table_name).toBe("user_event_scores");
    expect((await pool.query("SELECT to_regclass('public.group_standings') AS table_name")).rows[0].table_name).toBe("group_standings");
  });

  it("backfills the announced groups once and remains idempotent", async () => {
    const migration = await readFile("deploy/postgres/027-champions-shanghai-groups.sql", "utf8");
    await pool.query("DELETE FROM site_data_migrations WHERE id='027-champions-shanghai-groups'");
    await pool.query(migration);
    await pool.query(migration);

    const memberships = await pool.query<{ group_name: string; teams: string[] }>(
      `SELECT g.name AS group_name,array_agg(gt.team_id ORDER BY gt.display_order) AS teams
       FROM tournament_groups g
       JOIN tournament_group_teams gt ON gt.group_id=g.id AND gt.tournament_id=g.tournament_id
       WHERE g.tournament_id='champions-shanghai-2026'
       GROUP BY g.name,g.display_order ORDER BY g.display_order`,
    );
    expect(memberships.rows).toEqual([
      { group_name: "A", teams: ["100t", "t1", "jdg", "fut"] },
      { group_name: "B", teams: ["ge", "vit", "loud", "edg"] },
      { group_name: "C", teams: ["tl", "prx", "tyl", "g2"] },
      { group_name: "D", teams: ["ns", "nrg", "kc", "xlg"] },
    ]);
  });

  it("saves manual match statuses and scores, sorts undecided times last, and supports undecided teams", async () => {
    await serverApi.saveTournamentSchedule("shanghai-2026", "test-admin", [
      { id: "match-later", stage: "B 组首轮", startsAt: "2026-09-24T19:00:00+08:00", status: "live", teamAScore: 1, teamBScore: 1, teamAId: "vit", teamBId: "fut", bestOf: 3 },
      { id: "match-earlier", stage: "A 组首轮", startsAt: "2026-09-24T16:00:00+08:00", status: "completed", teamAScore: 2, teamBScore: 1, teamAId: "nrg", teamBId: "g2", bestOf: 3 },
      { id: "match-tbd", stage: "胜者组", startsAt: null, status: "scheduled", teamAScore: null, teamBScore: null, teamAId: null, teamBId: null, bestOf: 5 },
    ]);
    const data = await (await publicRoute.GET(request("/api/v1/tournaments/shanghai-2026"))).json();
    expect(data.matches.map((match: { id: string }) => match.id)).toEqual(["match-earlier", "match-later", "match-tbd"]);
    expect(data.matches[0]).toMatchObject({ stage: "A 组首轮", status: "completed", teamAScore: 2, teamBScore: 1, bestOf: 3, teamA: { id: "nrg" }, teamB: { id: "g2" } });
    expect(data.matches[1]).toMatchObject({ status: "live", teamAScore: 1, teamBScore: 1 });
    expect(data.matches[2]).toMatchObject({ startsAt: null, status: "scheduled", teamAScore: null, teamBScore: null, bestOf: 5, teamA: null, teamB: null });
    await expect(serverApi.saveTournamentSchedule("shanghai-2026", "test-admin", [
      { id: "match-invalid", stage: "无效对阵", startsAt: "2026-09-24T16:00:00+08:00", status: "scheduled", teamAScore: null, teamBScore: null, teamAId: "nrg", teamBId: "nrg", bestOf: 3 },
    ])).rejects.toMatchObject({ status: 400 });
    await expect(serverApi.saveTournamentSchedule("shanghai-2026", "test-admin", [
      { id: "match-invalid-score", stage: "无效比分", startsAt: null, status: "completed", teamAScore: 1, teamBScore: 1, teamAId: "nrg", teamBId: "g2", bestOf: 3 },
    ])).rejects.toMatchObject({ status: 400 });
  });

  it("saves administrator-maintained group standings and exposes them in rank order", async () => {
    await openTournament();
    const ranking = [...groups[0].teamIds].reverse();
    await expect(serverApi.saveGroupStandings("shanghai-2026", "test-admin", groups[0].groupId, ranking))
      .resolves.toMatchObject({ saved: true });
    const data = await (await publicRoute.GET(request("/api/v1/tournaments/shanghai-2026"))).json();
    expect(data.groups[0].standings).toEqual(ranking.map((teamId, index) => ({ position: index + 1, teamId })));
    await expect(serverApi.saveGroupStandings("shanghai-2026", "test-admin", groups[0].groupId, ["nrg", "g2", "loud", "vit"]))
      .rejects.toMatchObject({ status: 400 });
  });

  it("rejects duplicate, foreign-group, and exact-boundary submissions", async () => {
    await openTournament();
    const cookie = "prediction-session=1";
    expect((await predictionRoute.POST(request("/api/v1/tournaments/shanghai-2026/predictions", { groupId: groups[0].groupId, undefeatedTeamId: "nrg", qualifiedTeamId: "nrg" }, cookie))).status).toBe(400);
    expect((await predictionRoute.POST(request("/api/v1/tournaments/shanghai-2026/predictions", { groupId: groups[0].groupId, undefeatedTeamId: "nrg", qualifiedTeamId: "vit" }, cookie))).status).toBe(400);
    await pool.query("UPDATE tournaments SET prediction_lock_at=NOW() WHERE id='champions-shanghai-2026'");
    await pool.query("UPDATE prediction_stages SET prediction_open_at=NOW()-INTERVAL '1 second',prediction_lock_at=NOW() WHERE tournament_id='champions-shanghai-2026' AND stage='group'");
    expect((await predictionRoute.POST(request("/api/v1/tournaments/shanghai-2026/predictions", { groupId: groups[0].groupId, undefeatedTeamId: "nrg", qualifiedTeamId: "g2" }, cookie))).status).toBe(409);
  });

  it("derives a 0-12 score after all results and cascades predictions on account deletion", async () => {
    await openTournament();
    const cookie = "prediction-session=1";
    for (const group of groups) {
      expect((await predictionRoute.POST(request("/api/v1/tournaments/shanghai-2026/predictions", { groupId: group.groupId, undefeatedTeamId: group.teamIds[0], qualifiedTeamId: group.teamIds[1] }, cookie))).status).toBe(200);
    }
    await pool.query("UPDATE tournaments SET prediction_lock_at=NOW()-INTERVAL '1 second' WHERE id='champions-shanghai-2026'");
    for (const group of groups) await serverApi.saveGroupResult("shanghai-2026", "test-admin", { groupId: group.groupId, undefeatedTeamId: group.teamIds[0], secondTeamId: group.teamIds[1] });
    const data = await (await publicRoute.GET(request("/api/v1/tournaments/shanghai-2026", undefined, cookie))).json();
    expect(data.score).toMatchObject({ total: 12, maximum: 12 });
    expect(data.score.groups).toHaveLength(4);
    const guest = await (await publicRoute.GET(request("/api/v1/tournaments/shanghai-2026"))).json();
    expect(guest.score).toBeNull();
    const userId = (await pool.query("SELECT id FROM auth_users WHERE email='player@example.com'")).rows[0].id;
    await pool.query("DELETE FROM auth_users WHERE id=$1", [userId]);
    expect((await pool.query("SELECT * FROM group_predictions")).rows).toHaveLength(0);
  });

  it("rejects a forged userId and always writes the authenticated account", async () => {
    await openTournament();
    const otherUserId = "b".repeat(64);
    await pool.query("INSERT INTO auth_identity_ids (id) VALUES ($1)", [otherUserId]);
    await pool.query(
      `INSERT INTO auth_users (id,name,email,"emailVerified","interactionHash") VALUES ($1,'Other','other@example.com',TRUE,$2)`,
      [otherUserId, createHash("sha256").update(`account:${otherUserId}`).digest("hex")],
    );
    const response = await predictionRoute.POST(request(
      "/api/v1/tournaments/shanghai-2026/predictions",
      { groupId: groups[0].groupId, undefeatedTeamId: "nrg", qualifiedTeamId: "g2", userId: otherUserId },
      "prediction-session=1",
    ));
    expect(response.status).toBe(400);
    expect((await pool.query("SELECT * FROM group_predictions WHERE user_id=$1", [otherUserId])).rowCount).toBe(0);

    const valid = await groupPredictionRoute.PUT(
      request(`/api/v1/tournaments/shanghai-2026/predictions/groups/${groups[0].groupId}`, { undefeatedTeamId: "nrg", qualifiedTeamId: "g2" }, "prediction-session=1"),
      { params: Promise.resolve({ groupId: groups[0].groupId }) },
    );
    expect(valid.status).toBe(200);
    expect((await pool.query("SELECT user_id FROM group_predictions")).rows[0].user_id).toBe("a".repeat(64));
  });

  it("scores every stage, recalculates idempotently, and downgrades the coin after a correction", async () => {
    await openTournament();
    const cookie = "prediction-session=1";
    for (const group of groups) {
      await predictionRoute.POST(request("/api/v1/tournaments/shanghai-2026/predictions", {
        groupId: group.groupId,
        undefeatedTeamId: group.teamIds[0],
        qualifiedTeamId: group.teamIds[1],
      }, cookie));
    }
    await pool.query("UPDATE tournaments SET prediction_lock_at=NOW()-INTERVAL '1 second' WHERE id='champions-shanghai-2026'");
    await pool.query("UPDATE prediction_stages SET prediction_open_at=NOW()-INTERVAL '2 seconds',prediction_lock_at=NOW()-INTERVAL '1 second' WHERE tournament_id='champions-shanghai-2026' AND stage='group'");
    for (const group of groups) {
      await serverApi.saveGroupResult("shanghai-2026", "test-admin", {
        groupId: group.groupId,
        undefeatedTeamId: group.teamIds[0],
        secondTeamId: group.teamIds[1],
      });
    }

    const futureWindow = () => ({
      openAt: new Date(Date.now() - 60_000).toISOString(),
      lockAt: new Date(Date.now() + 60_000).toISOString(),
    });
    const submitStage = async (stage: "quarterfinal" | "semifinal", teamIds: string[]) => {
      const window = futureWindow();
      await serverApi.savePredictionStageWindow("shanghai-2026", stage, window.openAt, window.lockAt);
      const response = await knockoutPredictionRoute.PUT(
        request(`/api/v1/tournaments/shanghai-2026/predictions/${stage}`, { teamIds }, cookie),
        { params: Promise.resolve({ stage }) },
      );
      expect(response.status).toBe(200);
      await pool.query("UPDATE prediction_stages SET prediction_lock_at=NOW()-INTERVAL '1 second' WHERE tournament_id='champions-shanghai-2026' AND stage=$1", [stage]);
      await serverApi.saveKnockoutResults("shanghai-2026", "test-admin", stage, teamIds);
    };
    const semifinalists = ["nrg", "vit", "prx", "jdg"];
    await submitStage("quarterfinal", semifinalists);
    const finalists = ["nrg", "vit"];
    await submitStage("semifinal", finalists);

    const finalWindow = futureWindow();
    await serverApi.savePredictionStageWindow("shanghai-2026", "final", finalWindow.openAt, finalWindow.lockAt);
    const champion = await knockoutPredictionRoute.PUT(
      request("/api/v1/tournaments/shanghai-2026/predictions/final", { teamId: "nrg" }, cookie),
      { params: Promise.resolve({ stage: "final" }) },
    );
    expect(champion.status).toBe(200);
    await pool.query("UPDATE prediction_stages SET prediction_lock_at=NOW()-INTERVAL '1 second' WHERE tournament_id='champions-shanghai-2026' AND stage='final'");
    await serverApi.saveKnockoutResults("shanghai-2026", "test-admin", "final", ["nrg"]);

    const first = await serverApi.recalculateUserEventScore("champions-shanghai-2026", "a".repeat(64));
    const second = await serverApi.recalculateUserEventScore("champions-shanghai-2026", "a".repeat(64));
    expect(first).toEqual(second);
    expect(second).toEqual({ groupScore: 12, quarterfinalScore: 8, semifinalScore: 6, finalScore: 4, totalScore: 30, coinTier: "diamond" });
    expect(await ownedPickemHonors()).toEqual([...pickemHonorIds].sort());
    expect((await pool.query("SELECT COUNT(*)::integer AS count FROM score_breakdowns")).rows[0].count).toBe(15);

    for (const group of groups) {
      await serverApi.saveGroupResult("shanghai-2026", "test-admin", {
        groupId: group.groupId,
        undefeatedTeamId: group.teamIds[2],
        secondTeamId: group.teamIds[3],
      });
    }
    const corrected = await (await scoreRoute.GET(request("/api/v1/tournaments/shanghai-2026/score/me", undefined, cookie))).json();
    expect(corrected).toMatchObject({ groupScore: 0, quarterfinalScore: 8, semifinalScore: 6, finalScore: 4, totalScore: 18, coinTier: "gold" });
    expect((await pool.query("SELECT total_score,coin_tier FROM user_event_scores")).rows[0]).toEqual({ total_score: 18, coin_tier: "gold" });
    expect(await ownedPickemHonors()).toEqual([...pickemHonorIds].sort());
  });

  it("grants Bronze when the first submission is an eligible knockout prediction", async () => {
    await openTournament();
    for (const group of groups) {
      await pool.query(
        "INSERT INTO group_results (group_id,tournament_id,undefeated_qualified_team_id,second_qualified_team_id,updated_by) VALUES ($1,$2,$3,$4,'test-admin')",
        [group.groupId, tournamentId, group.teamIds[0], group.teamIds[1]],
      );
    }
    await serverApi.savePredictionStageWindow("shanghai-2026", "quarterfinal", new Date(Date.now() - 60_000).toISOString(), new Date(Date.now() + 60_000).toISOString());
    const response = await knockoutPredictionRoute.PUT(
      request("/api/v1/tournaments/shanghai-2026/predictions/quarterfinal", { teamIds: ["nrg", "vit", "prx", "jdg"] }, "prediction-session=1"),
      { params: Promise.resolve({ stage: "quarterfinal" }) },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ newHonors: ["shanghai_pickem_bronze"] });
    expect((await pool.query("SELECT COUNT(*)::integer AS count FROM knockout_predictions WHERE user_id=$1", [userId])).rows[0].count).toBe(4);
    expect(await ownedPickemHonors()).toEqual(["shanghai_pickem_bronze"]);
  });

  it("rolls back the prediction and Bronze together if the honor insert fails", async () => {
    await openTournament();
    await pool.query(`CREATE FUNCTION reject_pickem_bronze() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.honor_id = 'shanghai_pickem_bronze' THEN RAISE EXCEPTION 'test honor insert failure'; END IF; RETURN NEW; END $$`);
    await pool.query("CREATE TRIGGER reject_pickem_bronze_trigger BEFORE INSERT ON user_honors FOR EACH ROW EXECUTE FUNCTION reject_pickem_bronze()");
    try {
      const response = await predictionRoute.POST(request(
        "/api/v1/tournaments/shanghai-2026/predictions",
        { groupId: groups[0].groupId, undefeatedTeamId: "nrg", qualifiedTeamId: "g2" },
        "prediction-session=1",
      ));
      expect(response.status).toBe(503);
      expect((await pool.query("SELECT COUNT(*)::integer AS count FROM group_predictions WHERE user_id=$1", [userId])).rows[0].count).toBe(0);
      expect(await ownedPickemHonors()).toEqual([]);
    } finally {
      await pool.query("DROP TRIGGER reject_pickem_bronze_trigger ON user_honors");
      await pool.query("DROP FUNCTION reject_pickem_bronze()");
    }
  });

  it("does not grant Shanghai Bronze for another tournament", async () => {
    await pool.query(`INSERT INTO tournaments (id,slug,name,start_at,end_at,status)
      VALUES ('other-event','other-event','Other event',NOW()-INTERVAL '1 day',NOW()+INTERVAL '1 day','published')`);
    await pool.query("INSERT INTO tournament_groups (id,tournament_id,name,display_order) VALUES ('other-group','other-event','A',1)");
    await pool.query("INSERT INTO tournament_group_teams (tournament_id,group_id,team_id,display_order) VALUES ('other-event','other-group','nrg',1),('other-event','other-group','g2',2)");
    await pool.query(`INSERT INTO prediction_stages (tournament_id,stage,name,prediction_open_at,prediction_lock_at,status)
      VALUES ('other-event','group','Group',NOW()-INTERVAL '1 hour',NOW()+INTERVAL '1 hour','open')`);
    const { requireAccount } = await import("@/lib/account-server");
    const session = await requireAccount(new Headers({ cookie: "prediction-session=1" }));
    const saved = await serverApi.saveGroupPrediction("other-event", session, { groupId: "other-group", undefeatedTeamId: "nrg", qualifiedTeamId: "g2" });
    expect(saved.newHonors).toEqual([]);
    expect((await pool.query("SELECT COUNT(*)::integer AS count FROM group_predictions WHERE tournament_id='other-event' AND user_id=$1", [userId])).rows[0].count).toBe(1);
    expect(await ownedPickemHonors()).toEqual([]);
  });

  it("does not grant score honors before the final result exists, even if earlier points qualify", async () => {
    await seedFinalScore({ groupScore: 12, quarterfinalHits: 4, semifinalHits: 2, championCorrect: true, finalResultComplete: false });
    const early = await serverApi.recalculateUserEventScore(tournamentId, userId);
    expect(early.totalScore).toBe(26);
    expect(await ownedPickemHonors()).toEqual([]);
    await pool.query("INSERT INTO knockout_results (tournament_id,stage,team_id,updated_by) VALUES ($1,'final','nrg','test-admin')", [tournamentId]);
    const final = await serverApi.recalculateUserEventScore(tournamentId, userId);
    expect(final.totalScore).toBe(30);
    expect(await ownedPickemHonors()).toEqual([...pickemHonorIds].sort());
  });

  it.each([
    { expectedScore: 9, groupScore: 9, quarterfinalHits: 0, semifinalHits: 0, championCorrect: false, expectedHonors: ["shanghai_pickem_bronze"] },
    { expectedScore: 10, groupScore: 10, quarterfinalHits: 0, semifinalHits: 0, championCorrect: false, expectedHonors: ["shanghai_pickem_bronze", "shanghai_pickem_silver"] },
    { expectedScore: 17, groupScore: 9, quarterfinalHits: 4, semifinalHits: 0, championCorrect: false, expectedHonors: ["shanghai_pickem_bronze", "shanghai_pickem_silver"] },
    { expectedScore: 18, groupScore: 10, quarterfinalHits: 4, semifinalHits: 0, championCorrect: false, expectedHonors: ["shanghai_pickem_bronze", "shanghai_pickem_silver", "shanghai_pickem_gold"] },
    { expectedScore: 26, groupScore: 12, quarterfinalHits: 4, semifinalHits: 2, championCorrect: false, expectedHonors: ["shanghai_pickem_bronze", "shanghai_pickem_silver", "shanghai_pickem_gold"] },
    { expectedScore: 27, groupScore: 12, quarterfinalHits: 4, semifinalHits: 1, championCorrect: true, expectedHonors: pickemHonorIds },
    { expectedScore: 30, groupScore: 12, quarterfinalHits: 4, semifinalHits: 2, championCorrect: true, expectedHonors: pickemHonorIds },
  ])("grants cumulative final honors at $expectedScore points", async ({ expectedScore, expectedHonors, ...input }) => {
    await seedFinalScore(input);
    const score = await serverApi.recalculateUserEventScore(tournamentId, userId);
    expect(score.totalScore).toBe(expectedScore);
    expect(await ownedPickemHonors()).toEqual([...expectedHonors].sort());
    await serverApi.recalculateUserEventScore(tournamentId, userId);
    expect(await ownedPickemHonors()).toEqual([...expectedHonors].sort());
    expect((await pool.query("SELECT COUNT(*)::integer AS count FROM user_honors WHERE user_id=$1 AND honor_id=ANY($2::text[])", [userId, pickemHonorIds])).rows[0].count).toBe(expectedHonors.length);
  });

  it("explicitly rejects Diamond when the real champion prediction is wrong", async () => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("INSERT INTO knockout_results (tournament_id,stage,team_id,updated_by) VALUES ($1,'final','nrg','test-admin')", [tournamentId]);
      await client.query("INSERT INTO knockout_predictions (user_id,tournament_id,stage,slot,team_id) VALUES ($1,$2,'final',1,'vit')", [userId, tournamentId]);
      const evaluated = await honorApi.evaluateShanghaiPickemFinalHonors({ client, userId, tournamentId, totalScore: 27, participated: true });
      expect(evaluated.finalResultComplete).toBe(true);
      expect(evaluated.championCorrect).toBe(false);
      expect(evaluated.honorIdsToGrant).toEqual(pickemHonorIds.slice(0, 3));
      expect(evaluated.newHonors).toEqual(pickemHonorIds.slice(0, 3));
      await client.query("ROLLBACK");
    } finally { client.release(); }
    expect(await ownedPickemHonors()).toEqual([]);
  });

  it("returns empty playoff trends without seeds or complete predictions", async () => {
    const empty = { participantCount: 0, finalFour: [], grandFinalists: [], champion: [] };
    expect(await (await playoffStatsRoute.GET()).json()).toEqual(empty);
    await openTournament();
    await seedPerfectGroupsAndPlayoffSeeds();
    expect(await (await playoffStatsRoute.GET()).json()).toEqual(empty);
  });

  it("aggregates only complete playoff brackets from match picks and keeps the public response anonymous", async () => {
    await openTournament();
    const seeds = await seedPerfectGroupsAndPlayoffSeeds();
    const first = completePlayoffPicks(seeds);
    const secondUserId = "b".repeat(64);
    const partialUserId = "c".repeat(64);
    for (const [id, email] of [[secondUserId, "second@example.com"], [partialUserId, "partial@example.com"]]) {
      await pool.query("INSERT INTO auth_identity_ids (id) VALUES ($1)", [id]);
      await pool.query(`INSERT INTO auth_users (id,name,email,"emailVerified","interactionHash") VALUES ($1,'Player',$2,TRUE,$3)`,
        [id, email, createHash("sha256").update(`account:${id}`).digest("hex")]);
    }
    const readStats = async () => {
      const response = await playoffStatsRoute.GET();
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toContain("s-maxage=30");
      return response.json() as Promise<PlayoffPredictionStats>;
    };
    const sortedCounts = (groups: string[][]) => {
      const counts = new Map(Object.values(seeds).map((id) => [id, 0]));
      for (const group of groups) for (const id of group) counts.set(id, (counts.get(id) ?? 0) + 1);
      return [...counts].map(([teamId, count]) => ({ teamId, count }))
        .sort((a, b) => b.count - a.count || (a.teamId < b.teamId ? -1 : a.teamId > b.teamId ? 1 : 0));
    };
    const assertTotals = (stats: PlayoffPredictionStats) => {
      expect(stats.finalFour.reduce((sum, item) => sum + item.count, 0)).toBe(stats.participantCount * 4);
      expect(stats.grandFinalists.reduce((sum, item) => sum + item.count, 0)).toBe(stats.participantCount * 2);
      expect(stats.champion.reduce((sum, item) => sum + item.count, 0)).toBe(stats.participantCount);
    };

    await writePlayoffPicks(userId, first);
    const firstSets = deriveScoringSets(resolveBracket({ seeds, picks: first }));
    const one = await readStats();
    expect(one).toEqual({ participantCount: 1, finalFour: sortedCounts([firstSets.finalFour]), grandFinalists: sortedCounts([firstSets.grandFinalists]), champion: sortedCounts([firstSets.champion]) });
    assertTotals(one);

    await writePlayoffPicks(secondUserId, first);
    const twoSame = await readStats();
    expect(twoSame.participantCount).toBe(2);
    expect(twoSame.champion).toHaveLength(8);
    expect(twoSame.champion[0]).toEqual({ teamId: firstSets.champion[0], count: 2 });
    assertTotals(twoSame);

    const changed = completePlayoffPicks(seeds, { WB1: seeds.T2 });
    const changedSets = deriveScoringSets(resolveBracket({ seeds, picks: changed }));
    expect(changedSets.champion).not.toEqual(firstSets.champion);
    await writePlayoffPicks(secondUserId, changed);
    await pool.query("INSERT INTO playoff_match_predictions (user_id,tournament_id,match_key,winner_team_id) VALUES ($1,$2,'WB1',$3)", [partialUserId, tournamentId, seeds.T1]);
    await pool.query("INSERT INTO knockout_predictions (user_id,tournament_id,stage,slot,team_id) VALUES ($1,$2,'final',1,$3)", [partialUserId, tournamentId, seeds.T8]);
    const response = await playoffStatsRoute.GET();
    const body = await response.json() as PlayoffPredictionStats;
    expect(body).toEqual({ participantCount: 2, finalFour: sortedCounts([firstSets.finalFour, changedSets.finalFour]), grandFinalists: sortedCounts([firstSets.grandFinalists, changedSets.grandFinalists]), champion: sortedCounts([firstSets.champion, changedSets.champion]) });
    assertTotals(body);
    const publicJson = JSON.stringify(body);
    for (const privateField of ["user_id", "username", "email", "picks", partialUserId, secondUserId]) expect(publicJson).not.toContain(privateField);
  });

  it("serves an unconfigured playoff page state and rejects non-qualified seeds", async () => {
    await openTournament();
    const empty = await (await playoffsRoute.GET(request("/api/v1/tournaments/shanghai-2026/playoffs"))).json();
    expect(empty).toMatchObject({ seedStatus: { ready: false, count: 0 }, qualifiedTeams: [], matches: expect.any(Array) });
    expect(empty.matches).toHaveLength(14);

    for (const group of groups) {
      await pool.query(
        `INSERT INTO group_results (group_id,tournament_id,undefeated_qualified_team_id,second_qualified_team_id,updated_by)
         VALUES ($1,$2,$3,$4,'test-admin')`,
        [group.groupId, tournamentId, group.teamIds[0], group.teamIds[1]],
      );
    }
    const invalidSeeds = { T1: "loud", T2: "g2", T3: "vit", T4: "fut", T5: "prx", T6: "ns", T7: "jdg", T8: "xlg" } as const;
    await expect(playoffServerApi.savePlayoffSeeds("shanghai-2026", "player@example.com", invalidSeeds))
      .rejects.toMatchObject({ code: "INVALID_PLAYOFF_SEED" });
  });

  it("extends the announced playoff deadline once without resetting predictions or later admin edits", async () => {
    await openTournament();
    const seeds = await seedPerfectGroupsAndPlayoffSeeds();
    await serverApi.savePredictionStageWindow("shanghai-2026", "quarterfinal",
      new Date(Date.now() - 60_000).toISOString(), new Date(Date.now() + 86_400_000).toISOString());
    const picks = completePlayoffPicks(seeds);
    expect((await playoffPredictionRoute.PUT(putRequest(
      "/api/v1/tournaments/shanghai-2026/predictions/playoffs", { picks }, "prediction-session=1",
    ))).status).toBe(200);
    await saveActualResult("WB1", picks.WB1!);
    const before = (await pool.query("SELECT * FROM playoff_match_predictions WHERE tournament_id=$1 ORDER BY id", [tournamentId])).rows;
    await pool.query("UPDATE prediction_stages SET prediction_open_at='2026-10-05 00:00+08',prediction_lock_at='2026-10-07 00:00+08',status='locked' WHERE tournament_id=$1 AND stage='quarterfinal'", [tournamentId]);
    await pool.query("DELETE FROM site_data_migrations WHERE id='030-champions-shanghai-playoff-deadline'");
    const migration = await readFile("deploy/postgres/030-champions-shanghai-playoff-deadline.sql", "utf8");
    await pool.query(migration);
    const readWindow = async () => (await pool.query("SELECT prediction_open_at,prediction_lock_at,status FROM prediction_stages WHERE tournament_id=$1 AND stage='quarterfinal'", [tournamentId])).rows[0];
    expect(await readWindow()).toEqual({
      prediction_open_at: new Date("2026-10-05T00:00:00+08:00"),
      prediction_lock_at: new Date("2026-10-08T23:59:00+08:00"),
      status: "open",
    });
    expect((await pool.query("SELECT * FROM playoff_match_predictions WHERE tournament_id=$1 ORDER BY id", [tournamentId])).rows).toEqual(before);
    expect((await pool.query("SELECT winner_team_id FROM playoff_match_results WHERE tournament_id=$1 AND match_key='WB1'", [tournamentId])).rows[0].winner_team_id).toBe(picks.WB1);
    await pool.query("UPDATE prediction_stages SET prediction_lock_at='2026-10-08 22:00+08' WHERE tournament_id=$1 AND stage='quarterfinal'", [tournamentId]);
    await pool.query(migration);
    expect((await readWindow()).prediction_lock_at).toEqual(new Date("2026-10-08T22:00:00+08:00"));
  });

  it("refuses the one-time deadline extension after a later playoff result exists", async () => {
    const seeds = await prepareLockedPlayoffs();
    await saveActualResult("WB1", seeds.T1);
    await saveActualResult("WB2", seeds.T3);
    await saveActualResult("LB1", seeds.T2);
    await pool.query("DELETE FROM site_data_migrations WHERE id='030-champions-shanghai-playoff-deadline'");
    const before = (await pool.query("SELECT prediction_lock_at FROM prediction_stages WHERE tournament_id=$1 AND stage='quarterfinal'", [tournamentId])).rows[0];
    await expect(pool.query(await readFile("deploy/postgres/030-champions-shanghai-playoff-deadline.sql", "utf8")))
      .rejects.toThrow("Cannot extend the deadline");
    expect((await pool.query("SELECT prediction_lock_at FROM prediction_stages WHERE tournament_id=$1 AND stage='quarterfinal'", [tournamentId])).rows[0]).toEqual(before);
  });

  it("allows edits using known first-round results until lock and preserves the normal 30-point maximum", async () => {
    await openTournament();
    const seeds = await seedPerfectGroupsAndPlayoffSeeds();
    await expect(saveActualResult("WB1", seeds.T1)).rejects.toMatchObject({ code: "PREDICTION_NOT_LOCKED" });
    await serverApi.savePredictionStageWindow("shanghai-2026", "quarterfinal",
      new Date(Date.now() - 60_000).toISOString(), new Date(Date.now() + 86_400_000).toISOString());
    const original = completePlayoffPicks(seeds, { WB1: seeds.T2 });
    const submit = (picks: PlayoffPicks) => playoffPredictionRoute.PUT(putRequest(
      "/api/v1/tournaments/shanghai-2026/predictions/playoffs", { picks }, "prediction-session=1",
    ));
    expect((await submit(original)).status).toBe(200);
    const actual = completePlayoffPicks(seeds);
    for (const key of ["WB1", "WB2", "WB3", "WB4"] as const) {
      expect(await saveActualResult(key, actual[key]!)).toMatchObject({ saved: true, recalculated: false });
    }
    const state = await (await playoffsRoute.GET(request("/api/v1/tournaments/shanghai-2026/playoffs", undefined, "prediction-session=1"))).json();
    expect(state.predictionWindow).toMatchObject({ status: "open", canModify: true });
    expect(state.matches.filter((match: { actualWinner: unknown }) => match.actualWinner)).toHaveLength(4);
    expect(state.score.totalScore).toBe(12);
    expect((await submit(actual)).status).toBe(200);
    await expect(saveActualResult("LB1", actual.LB1!)).rejects.toMatchObject({ code: "PREDICTION_NOT_LOCKED" });
    await pool.query("UPDATE prediction_stages SET prediction_lock_at=NOW() WHERE tournament_id=$1 AND stage='quarterfinal'", [tournamentId]);
    const locked = await submit(original);
    expect(locked.status).toBe(409);
    expect(await locked.json()).toMatchObject({ code: "PREDICTION_LOCKED" });
    for (const definition of SHANGHAI_PLAYOFF_BRACKET) await saveActualResult(definition.matchKey, actual[definition.matchKey]!);
    expect(await serverApi.recalculateUserEventScore(tournamentId, userId)).toEqual({
      groupScore: 12, quarterfinalScore: 8, semifinalScore: 6, finalScore: 4, totalScore: 30, coinTier: "diamond",
    });
  });

  it("allows changing an actual result before any downstream match consumes it", async () => {
    const playoffSeeds = await prepareLockedPlayoffs();
    await saveActualResult("WB1", playoffSeeds.T1);

    await expect(saveActualResult("WB1", playoffSeeds.T2)).resolves.toMatchObject({ saved: true, unchanged: false });
    expect((await pool.query(
      "SELECT winner_team_id FROM playoff_match_results WHERE tournament_id=$1 AND match_key='WB1'",
      [tournamentId],
    )).rows[0].winner_team_id).toBe(playoffSeeds.T2);
  });

  it("rejects changing WB1 after WB5 consumes it and preserves result, cache, and score state", async () => {
    const playoffSeeds = await prepareLockedPlayoffs();
    await saveActualResult("WB1", playoffSeeds.T1);
    await saveActualResult("WB2", playoffSeeds.T3);
    await saveActualResult("WB5", playoffSeeds.T3);
    const cacheBefore = (await pool.query("SELECT stage,team_id FROM knockout_results WHERE tournament_id=$1 ORDER BY stage,team_id", [tournamentId])).rows;
    const scoresBefore = (await pool.query("SELECT * FROM user_event_scores WHERE tournament_id=$1 ORDER BY user_id", [tournamentId])).rows;

    await expect(saveActualResult("WB1", playoffSeeds.T2)).rejects.toMatchObject({
      status: 409,
      code: "PLAYOFF_RESULT_ALREADY_CONSUMED",
    });
    expect((await pool.query(
      "SELECT match_key,winner_team_id FROM playoff_match_results WHERE tournament_id=$1 AND match_key=ANY($2::text[]) ORDER BY match_key",
      [tournamentId, ["WB1", "WB5"]],
    )).rows).toEqual([
      { match_key: "WB1", winner_team_id: playoffSeeds.T1 },
      { match_key: "WB5", winner_team_id: playoffSeeds.T3 },
    ]);
    expect((await pool.query("SELECT stage,team_id FROM knockout_results WHERE tournament_id=$1 ORDER BY stage,team_id", [tournamentId])).rows).toEqual(cacheBefore);
    expect((await pool.query("SELECT * FROM user_event_scores WHERE tournament_id=$1 ORDER BY user_id", [tournamentId])).rows).toEqual(scoresBefore);
  });

  it("rejects changing WB1 after LB1 consumes it", async () => {
    const playoffSeeds = await prepareLockedPlayoffs();
    await saveActualResult("WB1", playoffSeeds.T1);
    await saveActualResult("WB2", playoffSeeds.T3);
    await saveActualResult("LB1", playoffSeeds.T4);

    await expect(saveActualResult("WB1", playoffSeeds.T2)).rejects.toMatchObject({
      status: 409,
      code: "PLAYOFF_RESULT_ALREADY_CONSUMED",
    });
  });

  it("rejects a consumed WB1 change even when every saved downstream winner remains structurally valid", async () => {
    const playoffSeeds = await prepareLockedPlayoffs();
    await saveActualResult("WB1", playoffSeeds.T1);
    await saveActualResult("WB2", playoffSeeds.T3);
    await saveActualResult("WB5", playoffSeeds.T3);
    await saveActualResult("LB1", playoffSeeds.T4);

    await expect(saveActualResult("WB1", playoffSeeds.T2)).rejects.toMatchObject({
      status: 409,
      code: "PLAYOFF_RESULT_ALREADY_CONSUMED",
      message: expect.stringContaining("WB5"),
    });
  });

  it("allows changing WB5 before WB7 or LB4 consumes it", async () => {
    const playoffSeeds = await prepareLockedPlayoffs();
    await saveActualResult("WB1", playoffSeeds.T1);
    await saveActualResult("WB2", playoffSeeds.T3);
    await saveActualResult("WB5", playoffSeeds.T1);

    await expect(saveActualResult("WB5", playoffSeeds.T3)).resolves.toMatchObject({ saved: true, unchanged: false });
    expect((await pool.query(
      "SELECT winner_team_id FROM playoff_match_results WHERE tournament_id=$1 AND match_key='WB5'",
      [tournamentId],
    )).rows[0].winner_team_id).toBe(playoffSeeds.T3);
  });

  it("rejects changing WB5 after LB4 consumes it", async () => {
    const playoffSeeds = await prepareLockedPlayoffs();
    await saveActualResult("WB1", playoffSeeds.T1);
    await saveActualResult("WB2", playoffSeeds.T3);
    await saveActualResult("WB3", playoffSeeds.T5);
    await saveActualResult("WB4", playoffSeeds.T7);
    await saveActualResult("LB2", playoffSeeds.T6);
    await saveActualResult("WB5", playoffSeeds.T1);
    await saveActualResult("LB4", playoffSeeds.T6);

    await expect(saveActualResult("WB5", playoffSeeds.T3)).rejects.toMatchObject({
      status: 409,
      code: "PLAYOFF_RESULT_ALREADY_CONSUMED",
    });
  });

  it("rejects changing WB5 after WB7 consumes it", async () => {
    const playoffSeeds = await prepareLockedPlayoffs();
    await saveActualResult("WB1", playoffSeeds.T1);
    await saveActualResult("WB2", playoffSeeds.T3);
    await saveActualResult("WB3", playoffSeeds.T5);
    await saveActualResult("WB4", playoffSeeds.T7);
    await saveActualResult("WB5", playoffSeeds.T1);
    await saveActualResult("WB6", playoffSeeds.T5);
    await saveActualResult("WB7", playoffSeeds.T1);

    await expect(saveActualResult("WB5", playoffSeeds.T3)).rejects.toMatchObject({
      status: 409,
      code: "PLAYOFF_RESULT_ALREADY_CONSUMED",
    });
  });

  it("replaces the final cache and fully recalculates scores when GF is corrected", async () => {
    await openTournament();
    const playoffSeeds = await seedPerfectGroupsAndPlayoffSeeds();
    await serverApi.savePredictionStageWindow(
      "shanghai-2026",
      "quarterfinal",
      new Date(Date.now() - 60_000).toISOString(),
      new Date(Date.now() + 60_000).toISOString(),
    );
    const actualResults = completePlayoffPicks(playoffSeeds);
    await playoffServerApi.savePlayoffBracket("shanghai-2026", {
      user: { id: userId, email: "player@example.com", banned: false },
      session: { id: "prediction-session" },
    } as never, actualResults);
    await pool.query("UPDATE prediction_stages SET prediction_lock_at=NOW()-INTERVAL '1 second' WHERE tournament_id=$1 AND stage='quarterfinal'", [tournamentId]);
    for (const definition of SHANGHAI_PLAYOFF_BRACKET) await saveActualResult(definition.matchKey, actualResults[definition.matchKey]!);
    const gf = resolveBracket({ seeds: playoffSeeds, picks: actualResults }).find((match) => match.matchKey === "GF")!;
    expect((await pool.query("SELECT final_score,total_score FROM user_event_scores WHERE tournament_id=$1 AND user_id=$2", [tournamentId, userId])).rows[0])
      .toEqual({ final_score: 4, total_score: 30 });

    await expect(saveActualResult("GF", gf.teamB!)).resolves.toMatchObject({ saved: true, unchanged: false, recalculated: true });
    expect((await pool.query("SELECT team_id FROM knockout_results WHERE tournament_id=$1 AND stage='final'", [tournamentId])).rows)
      .toEqual([{ team_id: gf.teamB }]);
    expect((await pool.query("SELECT final_score,total_score FROM user_event_scores WHERE tournament_id=$1 AND user_id=$2", [tournamentId, userId])).rows[0])
      .toEqual({ final_score: 0, total_score: 26 });
  });

  it("treats an identical actual result as a zero-write idempotent save", async () => {
    const playoffSeeds = await prepareLockedPlayoffs();
    await saveActualResult("WB1", playoffSeeds.T1);
    const before = (await pool.query(
      "SELECT updated_at,xmin::text AS xmin FROM playoff_match_results WHERE tournament_id=$1 AND match_key='WB1'",
      [tournamentId],
    )).rows[0];

    await expect(saveActualResult("WB1", playoffSeeds.T1)).resolves.toMatchObject({
      saved: true,
      unchanged: true,
      recalculated: false,
    });
    expect((await pool.query(
      "SELECT updated_at,xmin::text AS xmin FROM playoff_match_results WHERE tournament_id=$1 AND match_key='WB1'",
      [tournamentId],
    )).rows[0]).toEqual(before);
    expect((await pool.query("SELECT COUNT(*)::integer AS count FROM knockout_results WHERE tournament_id=$1", [tournamentId])).rows[0].count).toBe(0);
    expect((await pool.query("SELECT COUNT(*)::integer AS count FROM user_event_scores WHERE tournament_id=$1", [tournamentId])).rows[0].count).toBe(0);
  });

  it("refreshes the quarterfinal cache when an unconsumed LB4 correction changes the final four", async () => {
    const playoffSeeds = await prepareLockedPlayoffs();
    for (const [matchKey, winnerTeamId] of [
      ["WB1", playoffSeeds.T1], ["WB2", playoffSeeds.T3], ["WB3", playoffSeeds.T5], ["WB4", playoffSeeds.T7],
      ["LB1", playoffSeeds.T2], ["LB2", playoffSeeds.T6], ["WB5", playoffSeeds.T1], ["WB6", playoffSeeds.T5],
      ["LB3", playoffSeeds.T2], ["LB4", playoffSeeds.T6],
    ] as const) await saveActualResult(matchKey, winnerTeamId);
    expect((await pool.query("SELECT team_id FROM knockout_results WHERE tournament_id=$1 AND stage='quarterfinal' ORDER BY team_id", [tournamentId])).rows.map((row) => row.team_id))
      .toEqual([playoffSeeds.T1, playoffSeeds.T2, playoffSeeds.T5, playoffSeeds.T6].sort());

    await expect(saveActualResult("LB4", playoffSeeds.T3)).resolves.toMatchObject({ saved: true, unchanged: false, recalculated: true });
    expect((await pool.query("SELECT team_id FROM knockout_results WHERE tournament_id=$1 AND stage='quarterfinal' ORDER BY team_id", [tournamentId])).rows.map((row) => row.team_id))
      .toEqual([playoffSeeds.T1, playoffSeeds.T2, playoffSeeds.T3, playoffSeeds.T5].sort());
  });

  it("atomically saves, restores, overwrites, locks, scores, and freezes a full playoff bracket", async () => {
    await openTournament();
    const playoffSeeds = await seedPerfectGroupsAndPlayoffSeeds();
    const configured = await (await playoffsRoute.GET(request("/api/v1/tournaments/shanghai-2026/playoffs"))).json();
    expect(configured.seedStatus).toEqual({ ready: true, count: 8 });

    await serverApi.savePredictionStageWindow(
      "shanghai-2026",
      "quarterfinal",
      new Date(Date.now() - 60_000).toISOString(),
      new Date(Date.now() + 60_000).toISOString(),
    );
    const picks = completePlayoffPicks(playoffSeeds);
    const saved = await playoffPredictionRoute.PUT(putRequest(
      "/api/v1/tournaments/shanghai-2026/predictions/playoffs",
      { picks },
      "prediction-session=1",
    ));
    expect(saved.status).toBe(200);
    expect((await pool.query("SELECT COUNT(*)::integer AS count FROM playoff_match_predictions WHERE user_id=$1", [userId])).rows[0].count).toBe(14);
    expect((await pool.query("SELECT stage,COUNT(*)::integer AS count FROM knockout_predictions WHERE user_id=$1 GROUP BY stage ORDER BY stage", [userId])).rows)
      .toEqual([{ stage: "final", count: 1 }, { stage: "quarterfinal", count: 4 }, { stage: "semifinal", count: 2 }]);

    const restored = await (await playoffsRoute.GET(request("/api/v1/tournaments/shanghai-2026/playoffs", undefined, "prediction-session=1"))).json();
    expect(restored.myPredictionComplete).toBe(true);
    expect(restored.matches.filter((match: { myPrediction: unknown }) => match.myPrediction)).toHaveLength(14);

    const changed = completePlayoffPicks(playoffSeeds, { ...picks, WB1: playoffSeeds.T2 });
    expect((await playoffPredictionRoute.PUT(putRequest(
      "/api/v1/tournaments/shanghai-2026/predictions/playoffs",
      { picks: changed },
      "prediction-session=1",
    ))).status).toBe(200);
    expect((await pool.query("SELECT COUNT(*)::integer AS count FROM playoff_match_predictions WHERE user_id=$1", [userId])).rows[0].count).toBe(14);
    expect((await pool.query("SELECT winner_team_id FROM playoff_match_predictions WHERE user_id=$1 AND match_key='WB1'", [userId])).rows[0].winner_team_id).toBe(playoffSeeds.T2);

    await expect(playoffServerApi.savePlayoffSeeds("shanghai-2026", "player@example.com", { ...playoffSeeds, T1: playoffSeeds.T2, T2: playoffSeeds.T1 }))
      .rejects.toMatchObject({ status: 409, code: "PLAYOFF_BRACKET_ALREADY_USED" });
    await expect(playoffServerApi.savePlayoffSeeds("shanghai-2026", "player@example.com", playoffSeeds))
      .resolves.toMatchObject({ saved: true, unchanged: true });

    await pool.query("UPDATE prediction_stages SET prediction_lock_at=NOW()-INTERVAL '1 second' WHERE tournament_id=$1 AND stage='quarterfinal'", [tournamentId]);
    const locked = await playoffPredictionRoute.PUT(putRequest(
      "/api/v1/tournaments/shanghai-2026/predictions/playoffs",
      { picks: changed },
      "prediction-session=1",
    ));
    expect(locked.status).toBe(409);
    expect(await locked.json()).toMatchObject({ code: "PREDICTION_LOCKED" });

    await expect(playoffServerApi.savePlayoffMatchResult("shanghai-2026", "player@example.com", { matchKey: "WB5", winnerTeamId: playoffSeeds.T1 }))
      .rejects.toMatchObject({ status: 400 });

    for (const definition of SHANGHAI_PLAYOFF_BRACKET) {
      await playoffServerApi.savePlayoffMatchResult("shanghai-2026", "player@example.com", {
        matchKey: definition.matchKey,
        winnerTeamId: changed[definition.matchKey]!,
      });
      if (definition.matchKey === "LB4") {
        expect((await pool.query("SELECT COUNT(*)::integer AS count FROM knockout_results WHERE tournament_id=$1 AND stage='quarterfinal'", [tournamentId])).rows[0].count).toBe(4);
      }
      if (definition.matchKey === "LB6") {
        expect((await pool.query("SELECT COUNT(*)::integer AS count FROM knockout_results WHERE tournament_id=$1 AND stage='semifinal'", [tournamentId])).rows[0].count).toBe(2);
      }
    }
    expect((await pool.query("SELECT COUNT(*)::integer AS count FROM knockout_results WHERE tournament_id=$1 AND stage='final'", [tournamentId])).rows[0].count).toBe(1);
    const score = await serverApi.recalculateUserEventScore(tournamentId, userId);
    expect(score).toEqual({ groupScore: 12, quarterfinalScore: 8, semifinalScore: 6, finalScore: 4, totalScore: 30, coinTier: "diamond" });
    expect(score.totalScore).toBeLessThanOrEqual(30);
  });

  it("registers all four Pick'ems honors in the catalog", async () => {
    const { getHonorById } = await import("@/lib/account-honors");
    for (const [index, honorId] of pickemHonorIds.entries()) {
      expect(getHonorById(honorId)).toMatchObject({
        id: honorId,
        label: `上海冠军赛${["铜币", "银币", "金币", "钻石币"][index]}`,
        english: `PICK'EMS ${["BRONZE", "SILVER", "GOLD", "DIAMOND"][index]}`,
        type: "medal",
        shape: "circle",
      });
    }
  });
});
