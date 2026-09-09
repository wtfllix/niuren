import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { createHash } from "node:crypto";
import EmbeddedPostgres from "embedded-postgres";
import { NextRequest } from "next/server";
import type { Pool } from "pg";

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
let serverApi: typeof import("@/lib/shanghai-prediction-server");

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

const groups = ["a", "b", "c", "d"].map((name, index) => ({
  groupId: `champions-shanghai-2026-${name}`,
  teamIds: ["nrg", "g2", "loud", "100t", "vit", "fut", "tl", "kc", "prx", "ns", "ge", "t1", "jdg", "xlg", "tyl", "edg"].slice(index * 4, index * 4 + 4),
}));

async function openTournament() {
  await serverApi.saveTournamentConfiguration("shanghai-2026", "test-admin", "2026-09-24T00:00:00+08:00", groups);
  await serverApi.publishTournament("shanghai-2026", "test-admin");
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
  serverApi = await import("@/lib/shanghai-prediction-server");
}, 60000);

beforeEach(async () => {
  await pool.query("TRUNCATE auth_identity_ids, group_results, group_predictions, tournament_matches RESTART IDENTITY CASCADE");
  await pool.query("DELETE FROM tournament_group_teams WHERE tournament_id='champions-shanghai-2026'");
  await pool.query("UPDATE tournaments SET status='draft',prediction_lock_at=NULL,updated_by=NULL WHERE id='champions-shanghai-2026'");
  const userId = "a".repeat(64);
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
  });

  it("upserts one prediction per account and keeps participation counts distinct", async () => {
    await openTournament();
    const cookie = "prediction-session=1";
    const first = await predictionRoute.POST(request("/api/v1/tournaments/shanghai-2026/predictions", { groupId: groups[0].groupId, undefeatedTeamId: "nrg", qualifiedTeamId: "g2" }, cookie));
    expect(first.status).toBe(200);
    const changed = await predictionRoute.POST(request("/api/v1/tournaments/shanghai-2026/predictions", { groupId: groups[0].groupId, undefeatedTeamId: "g2", qualifiedTeamId: "nrg" }, cookie));
    expect(changed.status).toBe(200);
    expect((await pool.query("SELECT * FROM group_predictions")).rows).toHaveLength(1);
    const data = await (await publicRoute.GET(request("/api/v1/tournaments/shanghai-2026", undefined, cookie))).json();
    expect(data).toMatchObject({ participantCount: 1, myPredictions: [{ undefeatedTeamId: "g2", qualifiedTeamId: "nrg" }] });
    expect(data.groups[0].participantCount).toBe(1);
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
    await expect(serverApi.saveTournamentConfiguration("shanghai-2026", "test-admin", "2026-09-25T00:00:00+08:00", changedGroups)).rejects.toMatchObject({ status: 409 });
    await expect(serverApi.saveGroupResult("shanghai-2026", "test-admin", { groupId: groups[0].groupId, undefeatedTeamId: "nrg", secondTeamId: "g2" })).rejects.toMatchObject({ status: 409 });
  });

  it("can apply the idempotent migration again without changing the seed", async () => {
    await pool.query(await readFile("deploy/postgres/014-champions-shanghai-predictions.sql", "utf8"));
    await pool.query(await readFile("deploy/postgres/015-tournament-match-undecided-times.sql", "utf8"));
    await pool.query(await readFile("deploy/postgres/016-tournament-match-scores.sql", "utf8"));
    expect((await pool.query("SELECT COUNT(*)::integer AS count FROM teams")).rows[0].count).toBe(16);
    expect((await pool.query("SELECT COUNT(*)::integer AS count FROM tournament_groups WHERE tournament_id='champions-shanghai-2026'")).rows[0].count).toBe(4);
    expect((await pool.query("SELECT to_regclass('public.tournament_matches') AS table_name")).rows[0].table_name).toBe("tournament_matches");
    expect((await pool.query("SELECT is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name='tournament_matches' AND column_name='starts_at'")).rows[0].is_nullable).toBe("YES");
    expect((await pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='tournament_matches' AND column_name IN ('status','team_a_score','team_b_score') ORDER BY column_name")).rows.map((row) => row.column_name)).toEqual(["status", "team_a_score", "team_b_score"]);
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

  it("rejects duplicate, foreign-group, and exact-boundary submissions", async () => {
    await openTournament();
    const cookie = "prediction-session=1";
    expect((await predictionRoute.POST(request("/api/v1/tournaments/shanghai-2026/predictions", { groupId: groups[0].groupId, undefeatedTeamId: "nrg", qualifiedTeamId: "nrg" }, cookie))).status).toBe(400);
    expect((await predictionRoute.POST(request("/api/v1/tournaments/shanghai-2026/predictions", { groupId: groups[0].groupId, undefeatedTeamId: "nrg", qualifiedTeamId: "vit" }, cookie))).status).toBe(400);
    await pool.query("UPDATE tournaments SET prediction_lock_at=NOW() WHERE id='champions-shanghai-2026'");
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
});
