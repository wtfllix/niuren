import "server-only";
import type { PoolClient } from "pg";
import { accountInteractionHash } from "@/lib/auth";
import { accountSession, type AccountSession } from "@/lib/account-server";
import { getDatabasePool } from "@/lib/database";
import { lockInteractionWrite } from "@/lib/interaction-guard";
import {
  evaluateShanghaiPickemFinalHonors,
  evaluateShanghaiPickemParticipationHonors,
} from "@/lib/shanghai-pickem-honor-server";
import {
  groupScoreBreakdowns,
  getCoinTier,
  knockoutScoreBreakdowns,
  scoreGroup,
} from "@/lib/prediction-scoring";
import type {
  GroupPrediction,
  GroupResult,
  KnockoutPrediction,
  PredictionGroup,
  PredictionStage,
  PredictionStageStatus,
  PredictionTeam,
  ScoreBreakdown,
  StageWindow,
  TournamentMatch,
  TournamentMatchStatus,
  TournamentPhase,
} from "@/lib/shanghai-prediction-types";
import { KNOCKOUT_RESULT_COUNTS } from "@/lib/shanghai-prediction-types";

export class PredictionError extends Error {
  constructor(message: string, public status = 400, public code?: string) { super(message); }
}

type TournamentRow = {
  id: string;
  slug: string;
  name: string;
  start_at: Date;
  end_at: Date;
  prediction_lock_at: Date | null;
  status: "draft" | "published" | "archived";
  server_now: Date;
};

type GroupTeamRow = {
  group_id: string;
  group_name: string;
  group_order: number;
  team_id: string | null;
  team_name: string | null;
  short_name: string | null;
  logo_path: string | null;
  team_order: number | null;
  standing_position: number | null;
};

type PredictionStatRow = {
  group_id: string;
  team_id: string;
  undefeated_count: number;
  qualified_count: number;
};

const knockoutSelectionCounts = { quarterfinal: 4, semifinal: 2, final: 1 } as const;
const knockoutEligibleCounts = { quarterfinal: 8, semifinal: 4, final: 2 } as const;

type StageRow = {
  stage: PredictionStage;
  name: string;
  prediction_open_at: Date | null;
  prediction_lock_at: Date | null;
  configured_status: PredictionStageStatus;
  server_now: Date;
  result_count: number;
};

function stageStatus(row: StageRow): PredictionStageStatus {
  const expectedResults = row.stage === "group" ? 4 : KNOCKOUT_RESULT_COUNTS[row.stage];
  if (row.result_count === expectedResults) return "scored";
  if (!row.prediction_open_at || !row.prediction_lock_at || row.configured_status === "upcoming") return "upcoming";
  if (row.server_now < row.prediction_open_at) return "upcoming";
  if (row.server_now >= row.prediction_lock_at) return "locked";
  return "open";
}

export async function readStageWindows(client: Pick<PoolClient, "query">, tournamentId: string): Promise<StageWindow[]> {
  const result = await client.query<StageRow>(
    `SELECT stage.stage,stage.name,stage.prediction_open_at,stage.prediction_lock_at,
       stage.status AS configured_status,NOW() AS server_now,
       CASE WHEN stage.stage='group'
         THEN (SELECT COUNT(*)::integer FROM group_results result WHERE result.tournament_id=stage.tournament_id)
         ELSE (SELECT COUNT(*)::integer FROM knockout_results result WHERE result.tournament_id=stage.tournament_id AND result.stage=stage.stage)
       END AS result_count
     FROM prediction_stages stage WHERE stage.tournament_id=$1
     ORDER BY CASE stage.stage WHEN 'group' THEN 1 WHEN 'quarterfinal' THEN 2 WHEN 'semifinal' THEN 3 ELSE 4 END`,
    [tournamentId],
  );
  return result.rows.map((row) => {
    const status = stageStatus(row);
    return {
      stage: row.stage,
      name: row.name,
      predictionOpenAt: row.prediction_open_at?.toISOString() ?? null,
      predictionLockAt: row.prediction_lock_at?.toISOString() ?? null,
      status,
      canModify: status === "open",
    };
  });
}

function phaseFor(tournament: TournamentRow, resultCount: number, groupCount: number): TournamentPhase {
  if (tournament.status === "archived") return "archived";
  if (tournament.status !== "published" || !tournament.prediction_lock_at) return "draft";
  if (tournament.server_now < tournament.prediction_lock_at) return "open";
  return resultCount === groupCount ? "completed" : "locked";
}

function buildGroups(rows: GroupTeamRow[], counts: Map<string, number>) {
  const groups = new Map<string, PredictionGroup>();
  for (const row of rows) {
    let group = groups.get(row.group_id);
    if (!group) {
      group = { id: row.group_id, name: row.group_name, participantCount: counts.get(row.group_id) ?? 0, teams: [], standings: [] };
      groups.set(row.group_id, group);
    }
    if (row.team_id && row.team_name && row.short_name) {
      group.teams.push({ id: row.team_id, name: row.team_name, shortName: row.short_name, logo: row.logo_path });
      if (row.standing_position) group.standings.push({ position: row.standing_position, teamId: row.team_id });
    }
  }
  return [...groups.values()].map((group) => ({ ...group, standings: group.standings.sort((a, b) => a.position - b.position) }));
}

async function tournamentRow(slug: string, client: Pick<PoolClient, "query"> = getDatabasePool()!) {
  const result = await client.query<TournamentRow>(
    `SELECT id,slug,name,start_at,end_at,prediction_lock_at,status,NOW() AS server_now
     FROM tournaments WHERE slug=$1`, [slug],
  );
  if (!result.rowCount) throw new PredictionError("赛事不存在。", 404);
  return result.rows[0];
}

async function readPredictions(client: Pick<PoolClient, "query">, tournamentId: string, userId: string) {
  const result = await client.query<{
    group_id: string; undefeated_team_id: string; qualified_team_id: string; updated_at: Date;
  }>(
    `SELECT group_id,undefeated_team_id,qualified_team_id,updated_at
     FROM group_predictions WHERE tournament_id=$1 AND user_id=$2 ORDER BY group_id`,
    [tournamentId, userId],
  );
  return result.rows.map((row): GroupPrediction => ({
    groupId: row.group_id,
    undefeatedTeamId: row.undefeated_team_id,
    qualifiedTeamId: row.qualified_team_id,
    updatedAt: row.updated_at.toISOString(),
  }));
}

async function readResults(client: Pick<PoolClient, "query">, tournamentId: string) {
  const result = await client.query<{
    group_id: string; undefeated_qualified_team_id: string; second_qualified_team_id: string;
  }>(
    `SELECT group_id,undefeated_qualified_team_id,second_qualified_team_id
     FROM group_results WHERE tournament_id=$1 ORDER BY group_id`, [tournamentId],
  );
  return result.rows.map((row): GroupResult => ({
    groupId: row.group_id,
    undefeatedQualifiedTeamId: row.undefeated_qualified_team_id,
    secondQualifiedTeamId: row.second_qualified_team_id,
  }));
}

async function readMatches(client: Pick<PoolClient, "query">, tournamentId: string) {
  const result = await client.query<{
    id: string; stage: string; starts_at: Date | null; status: TournamentMatchStatus;
    team_a_score: number | null; team_b_score: number | null; best_of: 1 | 3 | 5;
    team_a_id: string | null; team_a_name: string | null; team_a_short_name: string | null; team_a_logo: string | null;
    team_b_id: string | null; team_b_name: string | null; team_b_short_name: string | null; team_b_logo: string | null;
  }>(
    `SELECT match.id,match.stage,match.starts_at,match.status,match.team_a_score,match.team_b_score,match.best_of,
       team_a.id AS team_a_id,team_a.name AS team_a_name,team_a.short_name AS team_a_short_name,team_a.logo_path AS team_a_logo,
       team_b.id AS team_b_id,team_b.name AS team_b_name,team_b.short_name AS team_b_short_name,team_b.logo_path AS team_b_logo
     FROM tournament_matches match
     LEFT JOIN teams team_a ON team_a.id=match.team_a_id
     LEFT JOIN teams team_b ON team_b.id=match.team_b_id
     WHERE match.tournament_id=$1 ORDER BY match.starts_at NULLS LAST,match.display_order`,
    [tournamentId],
  );
  const team = (id: string | null, name: string | null, shortName: string | null, logo: string | null): PredictionTeam | null => (
    id && name && shortName ? { id, name, shortName, logo } : null
  );
  return result.rows.map((row): TournamentMatch => ({
    id: row.id,
    stage: row.stage,
    startsAt: row.starts_at?.toISOString() ?? null,
    status: row.status,
    teamAScore: row.team_a_score,
    teamBScore: row.team_b_score,
    bestOf: row.best_of,
    teamA: team(row.team_a_id, row.team_a_name, row.team_a_short_name, row.team_a_logo),
    teamB: team(row.team_b_id, row.team_b_name, row.team_b_short_name, row.team_b_logo),
  }));
}

export async function getPublicTournament(slug: string, headers: Headers) {
  const pool = getDatabasePool();
  if (!pool) throw new PredictionError("预测服务暂时不可用。", 503);
  const session = await accountSession(headers);
  const tournament = await tournamentRow(slug, pool);
  const [groupRows, countRows, statRows, participantRows, results, predictions, matches, stages] = await Promise.all([
    pool.query<GroupTeamRow>(
      `SELECT g.id AS group_id,g.name AS group_name,g.display_order AS group_order,
        t.id AS team_id,t.name AS team_name,t.short_name,t.logo_path,gt.display_order AS team_order,
        standing.position AS standing_position
       FROM tournament_groups g
       LEFT JOIN tournament_group_teams gt ON gt.group_id=g.id
       LEFT JOIN teams t ON t.id=gt.team_id
       LEFT JOIN group_standings standing ON standing.group_id=g.id AND standing.team_id=gt.team_id
       WHERE g.tournament_id=$1 ORDER BY g.display_order,gt.display_order`, [tournament.id],
    ),
    pool.query<{ group_id: string; count: number }>(
      `SELECT g.id AS group_id,COUNT(p.id)::integer AS count FROM tournament_groups g
       LEFT JOIN group_predictions p ON p.group_id=g.id
       WHERE g.tournament_id=$1 GROUP BY g.id`, [tournament.id],
    ),
    pool.query<PredictionStatRow>(
      `SELECT g.id AS group_id,gt.team_id,
         COUNT(p.id) FILTER (WHERE p.undefeated_team_id=gt.team_id)::integer AS undefeated_count,
         COUNT(p.id) FILTER (WHERE p.qualified_team_id=gt.team_id)::integer AS qualified_count
       FROM tournament_groups g
       JOIN tournament_group_teams gt ON gt.group_id=g.id AND gt.tournament_id=g.tournament_id
       LEFT JOIN group_predictions p ON p.group_id=g.id AND p.tournament_id=g.tournament_id
       WHERE g.tournament_id=$1
       GROUP BY g.id,g.display_order,gt.team_id,gt.display_order
       ORDER BY g.display_order,gt.display_order`, [tournament.id],
    ),
    pool.query<{ count: number }>(
      `SELECT COUNT(*)::integer AS count FROM (
         SELECT user_id FROM group_predictions WHERE tournament_id=$1
         UNION SELECT user_id FROM knockout_predictions WHERE tournament_id=$1
       ) participant`, [tournament.id],
    ),
    readResults(pool, tournament.id),
    session ? readPredictions(pool, tournament.id, session.user.id) : Promise.resolve([]),
    readMatches(pool, tournament.id),
    readStageWindows(pool, tournament.id),
  ]);
  const counts = new Map(countRows.rows.map((row) => [row.group_id, row.count]));
  const groups = buildGroups(groupRows.rows, counts);
  const stats = new Map(statRows.rows.map((row) => [`${row.group_id}:${row.team_id}`, row]));
  const phase = phaseFor(tournament, results.length, groups.length);
  const scores = phase === "completed" && session
    ? predictions.map((prediction) => scoreGroup(prediction, results.find((result) => result.groupId === prediction.groupId)!))
    : [];
  return {
    tournament: {
      id: tournament.id,
      slug: tournament.slug,
      name: tournament.name,
      startAt: tournament.start_at.toISOString(),
      endAt: tournament.end_at.toISOString(),
      predictionLockAt: tournament.prediction_lock_at?.toISOString() ?? null,
      phase,
      serverTime: tournament.server_now.toISOString(),
    },
    groups,
    predictionStats: groups.map((group) => ({
      groupId: group.id,
      participantCount: group.participantCount,
      teams: group.teams.map((team) => {
        const stat = stats.get(`${group.id}:${team.id}`);
        return { teamId: team.id, undefeatedCount: stat?.undefeated_count ?? 0, qualifiedCount: stat?.qualified_count ?? 0 };
      }),
    })),
    matches,
    stages,
    participantCount: participantRows.rows[0]?.count ?? 0,
    authenticated: Boolean(session),
    myPredictions: predictions,
    results: phase === "completed" ? results : [],
    score: phase === "completed" && session ? { total: scores.reduce((sum, item) => sum + item.score, 0), maximum: 12, groups: scores } : null,
  };
}

export async function saveTournamentSchedule(
  slug: string,
  actor: string,
  matches: {
    id: string; stage: string; startsAt: string | null; status: TournamentMatchStatus;
    teamAScore: number | null; teamBScore: number | null;
    teamAId: string | null; teamBId: string | null; bestOf: 1 | 3 | 5;
  }[],
) {
  if (new Set(matches.map((match) => match.id)).size !== matches.length) throw new PredictionError("赛程节点 ID 不能重复。");
  const parsed = matches.map((match) => ({ ...match, startsAt: match.startsAt === null ? null : new Date(match.startsAt) }));
  if (parsed.some((match) => match.startsAt && Number.isNaN(match.startsAt.getTime()))) throw new PredictionError("比赛时间无效。");
  if (parsed.some((match) => match.teamAId && match.teamAId === match.teamBId)) throw new PredictionError("同一场比赛的双方队伍不能相同。");
  for (const match of parsed) {
    const scores = [match.teamAScore, match.teamBScore];
    const hasScores = scores.every((score) => score !== null);
    if (scores.some((score) => score !== null) !== hasScores) throw new PredictionError("双方比分必须同时填写或同时留空。");
    if (hasScores && (!match.teamAId || !match.teamBId)) throw new PredictionError("填写比分前必须先选择双方队伍。");
    if ((match.status === "scheduled" || match.status === "cancelled") && hasScores) throw new PredictionError("未开始或已取消的比赛不能填写比分。");
    const winsRequired = (match.bestOf + 1) / 2;
    if (scores.some((score) => score !== null && score > winsRequired)) throw new PredictionError(`BO${match.bestOf} 比分超出有效范围。`);
    if (match.status === "completed" && (
      !hasScores || match.teamAScore === match.teamBScore
      || Math.max(match.teamAScore!, match.teamBScore!) !== winsRequired
    )) throw new PredictionError(`已结束的 BO${match.bestOf} 比赛必须填写有效终局比分。`);
  }
  const pool = getDatabasePool();
  if (!pool) throw new PredictionError("数据库不可用。", 503);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const tournament = await client.query<{ id: string }>("SELECT id FROM tournaments WHERE slug=$1 FOR UPDATE", [slug]);
    const tournamentId = tournament.rows[0]?.id;
    if (!tournamentId) throw new PredictionError("赛事不存在。", 404);
    const teamIds = [...new Set(matches.flatMap((match) => [match.teamAId, match.teamBId]).filter((id): id is string => Boolean(id)))];
    if (teamIds.length) {
      const validTeams = await client.query("SELECT id FROM teams WHERE id=ANY($1::text[])", [teamIds]);
      if (validTeams.rowCount !== teamIds.length) throw new PredictionError("赛程包含未知队伍。");
    }
    await client.query("DELETE FROM tournament_matches WHERE tournament_id=$1", [tournamentId]);
    for (const [index, match] of parsed.entries()) {
      await client.query(
        `INSERT INTO tournament_matches (id,tournament_id,stage,starts_at,status,team_a_score,team_b_score,team_a_id,team_b_id,best_of,display_order,updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [match.id, tournamentId, match.stage.trim(), match.startsAt, match.status, match.teamAScore, match.teamBScore, match.teamAId, match.teamBId, match.bestOf, index + 1, actor],
      );
    }
    await client.query("UPDATE tournaments SET updated_by=$2,updated_at=NOW() WHERE id=$1", [tournamentId, actor]);
    await client.query("COMMIT");
    return { saved: true, count: matches.length };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

export async function assertLiveSession(client: PoolClient, session: AccountSession) {
  const valid = await client.query(
    `SELECT 1 FROM auth_users account JOIN auth_sessions session ON session."userId"=account.id
     WHERE account.id=$1 AND session.id=$2 AND session."expiresAt">NOW() AND NOT account.banned`,
    [session.user.id, session.session.id],
  );
  if (!valid.rowCount) throw new PredictionError("登录已失效，请重新登录。", 401);
}

export async function assertStageOpen(client: PoolClient, tournamentId: string, stage: PredictionStage) {
  const result = await client.query<{
    prediction_open_at: Date | null; prediction_lock_at: Date | null; status: PredictionStageStatus; server_now: Date;
  }>(
    `SELECT prediction_open_at,prediction_lock_at,status,NOW() AS server_now
     FROM prediction_stages WHERE tournament_id=$1 AND stage=$2 FOR SHARE`,
    [tournamentId, stage],
  );
  const current = result.rows[0];
  if (!current || current.status === "upcoming" || !current.prediction_open_at || current.server_now < current.prediction_open_at) {
    throw new PredictionError("预测尚未开放。", 409, "PREDICTION_NOT_OPEN");
  }
  if (!current.prediction_lock_at || current.server_now >= current.prediction_lock_at || current.status === "locked" || current.status === "scored") {
    throw new PredictionError("预测已截止。", 409, "PREDICTION_LOCKED");
  }
}

export async function saveGroupPrediction(
  slug: string,
  session: AccountSession,
  input: { groupId: string; undefeatedTeamId: string; qualifiedTeamId: string },
) {
  if (input.undefeatedTeamId === input.qualifiedTeamId) throw new PredictionError("两支晋级队伍不能相同。");
  const pool = getDatabasePool();
  if (!pool) throw new PredictionError("预测服务暂时不可用。", 503);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await lockInteractionWrite(client, accountInteractionHash(session.user.id));
    await assertLiveSession(client, session);
    const tournament = await client.query<TournamentRow>(
      `SELECT id,slug,name,start_at,end_at,prediction_lock_at,status,NOW() AS server_now
       FROM tournaments WHERE slug=$1 FOR SHARE`, [slug],
    );
    const current = tournament.rows[0];
    if (!current) throw new PredictionError("赛事不存在。", 404);
    if (current.status !== "published") throw new PredictionError("预测尚未开放。", 409, "PREDICTION_NOT_OPEN");
    await assertStageOpen(client, current.id, "group");
    const membership = await client.query<{ team_id: string }>(
      `SELECT gt.team_id FROM tournament_group_teams gt JOIN tournament_groups g ON g.id=gt.group_id
       WHERE gt.group_id=$1 AND g.tournament_id=$2 AND gt.team_id=ANY($3::text[])`,
      [input.groupId, current.id, [input.undefeatedTeamId, input.qualifiedTeamId]],
    );
    if (membership.rowCount !== 2) throw new PredictionError("所选队伍不属于这个小组。");
    const saved = await client.query<{ group_id: string; undefeated_team_id: string; qualified_team_id: string; updated_at: Date }>(
      `INSERT INTO group_predictions (user_id,tournament_id,group_id,undefeated_team_id,qualified_team_id)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (user_id,tournament_id,group_id) DO UPDATE SET
         undefeated_team_id=EXCLUDED.undefeated_team_id,qualified_team_id=EXCLUDED.qualified_team_id,updated_at=NOW()
       RETURNING group_id,undefeated_team_id,qualified_team_id,updated_at`,
      [session.user.id, current.id, input.groupId, input.undefeatedTeamId, input.qualifiedTeamId],
    );
    const { newHonors } = await evaluateShanghaiPickemParticipationHonors({
      client, userId: session.user.id, tournamentId: current.id, stage: "group",
    });
    await client.query("COMMIT");
    const row = saved.rows[0];
    return {
      prediction: { groupId: row.group_id, undefeatedTeamId: row.undefeated_team_id, qualifiedTeamId: row.qualified_team_id, updatedAt: row.updated_at.toISOString() },
      newHonors,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

export async function getTournamentAdmin(slug: string) {
  const pool = getDatabasePool();
  if (!pool) throw new PredictionError("数据库不可用。", 503);
  const publicData = await getPublicTournament(slug, new Headers());
  const teams = await pool.query<{ id: string; name: string; short_name: string; logo_path: string | null }>(
    "SELECT id,name,short_name,logo_path FROM teams ORDER BY short_name",
  );
  const results = await readResults(pool, publicData.tournament.id);
  const status = await pool.query<{ status: string; updated_by: string | null }>("SELECT status,updated_by FROM tournaments WHERE id=$1", [publicData.tournament.id]);
  return {
    ...publicData,
    tournament: { ...publicData.tournament, status: status.rows[0].status, updatedBy: status.rows[0].updated_by },
    availableTeams: teams.rows.map((row): PredictionTeam => ({ id: row.id, name: row.name, shortName: row.short_name, logo: row.logo_path })),
    results,
  };
}

export async function saveGroupStandings(slug: string, actor: string, groupId: string, teamIds: string[]) {
  if (teamIds.length !== 4 || new Set(teamIds).size !== 4) throw new PredictionError("实时排名必须包含四支不同队伍。");
  const pool = getDatabasePool();
  if (!pool) throw new PredictionError("数据库不可用。", 503);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const tournament = await client.query<{ id: string }>("SELECT id FROM tournaments WHERE slug=$1 FOR SHARE", [slug]);
    const tournamentId = tournament.rows[0]?.id;
    if (!tournamentId) throw new PredictionError("赛事不存在。", 404);
    const membership = await client.query(
      `SELECT team_id FROM tournament_group_teams
       WHERE tournament_id=$1 AND group_id=$2 AND team_id=ANY($3::text[])`,
      [tournamentId, groupId, teamIds],
    );
    if (membership.rowCount !== 4) throw new PredictionError("排名队伍不属于这个小组。");
    await client.query("DELETE FROM group_standings WHERE tournament_id=$1 AND group_id=$2", [tournamentId, groupId]);
    for (const [index, teamId] of teamIds.entries()) {
      await client.query(
        `INSERT INTO group_standings (tournament_id,group_id,team_id,position,updated_by)
         VALUES ($1,$2,$3,$4,$5)`,
        [tournamentId, groupId, teamId, index + 1, actor],
      );
    }
    await client.query("COMMIT");
    return { saved: true, groupId, standings: teamIds.map((teamId, index) => ({ position: index + 1, teamId })) };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

export async function saveTournamentConfiguration(
  slug: string,
  actor: string,
  lockAt: string,
  groups: { groupId: string; teamIds: string[] }[],
) {
  const parsedLock = new Date(lockAt);
  if (Number.isNaN(parsedLock.getTime())) throw new PredictionError("截止时间无效。");
  const client = await getDatabasePool()!.connect();
  try {
    await client.query("BEGIN");
    const tournament = await client.query<TournamentRow>(
      `SELECT id,slug,name,start_at,end_at,prediction_lock_at,status,NOW() AS server_now FROM tournaments WHERE slug=$1 FOR UPDATE`, [slug],
    );
    const current = tournament.rows[0];
    if (!current) throw new PredictionError("赛事不存在。", 404);
    if (current.prediction_lock_at && current.server_now >= current.prediction_lock_at) throw new PredictionError("活动已经截止，不能重新开放。", 409);
    if (parsedLock <= current.server_now) throw new PredictionError("截止时间必须晚于当前时间。");
    const expected = await client.query<{ id: string }>("SELECT id FROM tournament_groups WHERE tournament_id=$1 ORDER BY display_order", [current.id]);
    const expectedIds = expected.rows.map((row) => row.id);
    if (groups.length !== expectedIds.length || new Set(groups.map((group) => group.groupId)).size !== expectedIds.length || groups.some((group) => !expectedIds.includes(group.groupId) || group.teamIds.length !== 4 || new Set(group.teamIds).size !== 4)) {
      throw new PredictionError("每个小组必须配置四支不同队伍。");
    }
    const allTeamIds = groups.flatMap((group) => group.teamIds);
    if (new Set(allTeamIds).size !== allTeamIds.length) throw new PredictionError("同一支队伍不能出现在多个小组。");
    const validTeams = await client.query("SELECT id FROM teams WHERE id=ANY($1::text[])", [allTeamIds]);
    if (validTeams.rowCount !== allTeamIds.length) throw new PredictionError("配置包含未知队伍。");
    const predictionCount = await client.query<{ count: number }>("SELECT COUNT(*)::integer AS count FROM group_predictions WHERE tournament_id=$1", [current.id]);
    if (predictionCount.rows[0].count > 0) {
      const membership = await client.query<{ group_id: string; team_id: string }>("SELECT group_id,team_id FROM tournament_group_teams WHERE tournament_id=$1", [current.id]);
      const before = membership.rows.map((row) => `${row.group_id}:${row.team_id}`).sort();
      const after = groups.flatMap((group) => group.teamIds.map((teamId) => `${group.groupId}:${teamId}`)).sort();
      if (before.join("|") !== after.join("|")) throw new PredictionError("已有用户参与，不能再修改分组。", 409);
    } else {
      await client.query("DELETE FROM tournament_group_teams WHERE tournament_id=$1", [current.id]);
      for (const group of groups) {
        for (const [index, teamId] of group.teamIds.entries()) {
          await client.query(
            "INSERT INTO tournament_group_teams (tournament_id,group_id,team_id,display_order) VALUES ($1,$2,$3,$4)",
            [current.id, group.groupId, teamId, index + 1],
          );
        }
      }
    }
    await client.query("UPDATE tournaments SET prediction_lock_at=$2,updated_by=$3,updated_at=NOW() WHERE id=$1", [current.id, parsedLock, actor]);
    await client.query(
      `UPDATE prediction_stages SET prediction_lock_at=$2,updated_at=NOW() WHERE tournament_id=$1 AND stage='group'`,
      [current.id, parsedLock],
    );
    await client.query("COMMIT");
    return { saved: true };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

export async function publishTournament(slug: string, actor: string) {
  const client = await getDatabasePool()!.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<{ id: string }>(
      `UPDATE tournaments tournament SET status='published',updated_by=$2,updated_at=NOW()
       WHERE slug=$1 AND status<>'archived' AND prediction_lock_at>NOW()
         AND (SELECT COUNT(*) FROM tournament_group_teams WHERE tournament_id=tournament.id)=16
         AND (SELECT COUNT(*) FROM tournament_groups g WHERE g.tournament_id=tournament.id
           AND (SELECT COUNT(*) FROM tournament_group_teams gt WHERE gt.group_id=g.id)=4)=4
       RETURNING id`, [slug, actor],
    );
    if (!result.rowCount) throw new PredictionError("请先配置完整分组和未来的截止时间。", 409);
    await client.query(
      `UPDATE prediction_stages SET prediction_open_at=COALESCE(prediction_open_at,NOW()),status='open',updated_at=NOW()
       WHERE tournament_id=$1 AND stage='group'`,
      [result.rows[0].id],
    );
    await client.query("COMMIT");
    return { published: true };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

export async function saveGroupResult(
  slug: string,
  actor: string,
  input: { groupId: string; undefeatedTeamId: string; secondTeamId: string },
) {
  if (input.undefeatedTeamId === input.secondTeamId) throw new PredictionError("两支晋级队伍不能相同。");
  const pool = getDatabasePool()!;
  const tournament = await tournamentRow(slug, pool);
  if (tournament.status !== "published" || !tournament.prediction_lock_at || tournament.server_now < tournament.prediction_lock_at) {
    throw new PredictionError("只能在预测截止后录入赛果。", 409);
  }
  const membership = await pool.query(
    `SELECT team_id FROM tournament_group_teams WHERE tournament_id=$1 AND group_id=$2 AND team_id=ANY($3::text[])`,
    [tournament.id, input.groupId, [input.undefeatedTeamId, input.secondTeamId]],
  );
  if (membership.rowCount !== 2) throw new PredictionError("赛果队伍不属于这个小组。");
  await pool.query(
    `INSERT INTO group_results (group_id,tournament_id,undefeated_qualified_team_id,second_qualified_team_id,updated_by)
     VALUES ($1,$2,$3,$4,$5) ON CONFLICT (group_id) DO UPDATE SET
       undefeated_qualified_team_id=EXCLUDED.undefeated_qualified_team_id,
       second_qualified_team_id=EXCLUDED.second_qualified_team_id,updated_by=EXCLUDED.updated_by,updated_at=NOW()`,
    [input.groupId, tournament.id, input.undefeatedTeamId, input.secondTeamId, actor],
  );
  await pool.query(
    `UPDATE prediction_stages SET status='scored',updated_at=NOW()
     WHERE tournament_id=$1 AND stage='group'
       AND (SELECT COUNT(*) FROM group_results WHERE tournament_id=$1)=4`,
    [tournament.id],
  );
  await recalculateEventScores(tournament.id);
  return { saved: true, recalculated: true };
}

async function readKnockoutPredictions(
  client: Pick<PoolClient, "query">,
  tournamentId: string,
  userId: string,
): Promise<KnockoutPrediction[]> {
  const result = await client.query<{
    stage: Exclude<PredictionStage, "group">; team_id: string; updated_at: Date;
  }>(
    `SELECT stage,team_id,updated_at FROM knockout_predictions
     WHERE tournament_id=$1 AND user_id=$2 ORDER BY
       CASE stage WHEN 'quarterfinal' THEN 1 WHEN 'semifinal' THEN 2 ELSE 3 END,slot`,
    [tournamentId, userId],
  );
  const predictions = new Map<Exclude<PredictionStage, "group">, KnockoutPrediction>();
  for (const row of result.rows) {
    const existing = predictions.get(row.stage);
    if (existing) {
      existing.teamIds.push(row.team_id);
      if (row.updated_at > new Date(existing.updatedAt)) existing.updatedAt = row.updated_at.toISOString();
    } else {
      predictions.set(row.stage, { stage: row.stage, teamIds: [row.team_id], updatedAt: row.updated_at.toISOString() });
    }
  }
  return [...predictions.values()];
}

async function eligibleTeamIds(
  client: Pick<PoolClient, "query">,
  tournamentId: string,
  stage: Exclude<PredictionStage, "group">,
) {
  if (stage === "quarterfinal") {
    const result = await client.query<{ team_id: string }>(
      `SELECT undefeated_qualified_team_id AS team_id FROM group_results WHERE tournament_id=$1
       UNION SELECT second_qualified_team_id FROM group_results WHERE tournament_id=$1`,
      [tournamentId],
    );
    return result.rows.map((row) => row.team_id);
  }
  const previous = stage === "semifinal" ? "quarterfinal" : "semifinal";
  const result = await client.query<{ team_id: string }>(
    "SELECT team_id FROM knockout_results WHERE tournament_id=$1 AND stage=$2 AND qualified ORDER BY team_id",
    [tournamentId, previous],
  );
  return result.rows.map((row) => row.team_id);
}

export async function getMyPredictions(slug: string, session: AccountSession) {
  const pool = getDatabasePool();
  if (!pool) throw new PredictionError("预测服务暂时不可用。", 503);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await assertLiveSession(client, session);
    const tournament = await tournamentRow(slug, client);
    const stages = await readStageWindows(client, tournament.id);
    const groupPredictions = await readPredictions(client, tournament.id, session.user.id);
    const knockoutPredictions = await readKnockoutPredictions(client, tournament.id, session.user.id);
    await client.query("COMMIT");
    return { tournamentId: tournament.id, stages, groupPredictions, knockoutPredictions };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

export async function saveKnockoutPrediction(
  slug: string,
  session: AccountSession,
  stage: Exclude<PredictionStage, "group">,
  teamIds: string[],
) {
  const expected = knockoutSelectionCounts[stage];
  if (teamIds.length !== expected || new Set(teamIds).size !== expected) {
    throw new PredictionError(`${stage === "quarterfinal" ? "八强" : stage === "semifinal" ? "四强" : "冠军"}预测队伍数量无效。`);
  }
  const pool = getDatabasePool();
  if (!pool) throw new PredictionError("预测服务暂时不可用。", 503);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await lockInteractionWrite(client, accountInteractionHash(session.user.id));
    await assertLiveSession(client, session);
    const tournament = await tournamentRow(slug, client);
    if (tournament.status !== "published") throw new PredictionError("预测尚未开放。", 409, "PREDICTION_NOT_OPEN");
    await assertStageOpen(client, tournament.id, stage);
    const eligible = await eligibleTeamIds(client, tournament.id, stage);
    if (eligible.length !== knockoutEligibleCounts[stage] || teamIds.some((teamId) => !eligible.includes(teamId))) {
      throw new PredictionError("所选队伍不属于当前阶段。", 400, "INVALID_STAGE_TEAM");
    }
    const canonicalTeamIds = [...teamIds].sort();
    await client.query(
      "DELETE FROM knockout_predictions WHERE tournament_id=$1 AND user_id=$2 AND stage=$3",
      [tournament.id, session.user.id, stage],
    );
    for (const [index, teamId] of canonicalTeamIds.entries()) {
      await client.query(
        `INSERT INTO knockout_predictions (user_id,tournament_id,stage,slot,team_id)
         VALUES ($1,$2,$3,$4,$5)`,
        [session.user.id, tournament.id, stage, index + 1, teamId],
      );
    }
    const { newHonors } = await evaluateShanghaiPickemParticipationHonors({
      client, userId: session.user.id, tournamentId: tournament.id, stage,
    });
    await client.query("COMMIT");
    return { prediction: { stage, teamIds: canonicalTeamIds }, newHonors };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

type KnockoutPredictionRow = {
  stage: Exclude<PredictionStage, "group">;
  team_id: string;
};

async function recalculateUserEventScoreWithClient(client: PoolClient, tournamentId: string, userId: string) {
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))", [tournamentId, userId]);
  const groupPredictions = await readPredictions(client, tournamentId, userId);
  const groupResults = await readResults(client, tournamentId);
  const knockoutPredictionsResult = await client.query<KnockoutPredictionRow>(
    "SELECT stage,team_id FROM knockout_predictions WHERE tournament_id=$1 AND user_id=$2 ORDER BY stage,slot",
    [tournamentId, userId],
  );
  const knockoutResultsResult = await client.query<{ stage: Exclude<PredictionStage, "group">; team_id: string }>(
    "SELECT stage,team_id FROM knockout_results WHERE tournament_id=$1 AND qualified ORDER BY stage,team_id",
    [tournamentId],
  );
  const participated = groupPredictions.length > 0 || knockoutPredictionsResult.rows.length > 0;
  await client.query("DELETE FROM score_breakdowns WHERE tournament_id=$1 AND user_id=$2", [tournamentId, userId]);
  if (!participated) {
    await client.query("DELETE FROM user_event_scores WHERE tournament_id=$1 AND user_id=$2", [tournamentId, userId]);
    return { groupScore: 0, quarterfinalScore: 0, semifinalScore: 0, finalScore: 0, totalScore: 0, coinTier: "none" as const };
  }

  const breakdowns: ScoreBreakdown[] = [];
  for (const prediction of groupPredictions) {
    const result = groupResults.find((item) => item.groupId === prediction.groupId);
    if (result) breakdowns.push(...groupScoreBreakdowns(prediction, result));
  }
  for (const stage of ["quarterfinal", "semifinal", "final"] as const) {
    const predictions = knockoutPredictionsResult.rows.filter((row) => row.stage === stage).map((row) => row.team_id);
    const results = knockoutResultsResult.rows.filter((row) => row.stage === stage).map((row) => row.team_id);
    if (results.length === KNOCKOUT_RESULT_COUNTS[stage]) breakdowns.push(...knockoutScoreBreakdowns(stage, predictions, results));
  }
  for (const item of breakdowns) {
    await client.query(
      `INSERT INTO score_breakdowns (tournament_id,user_id,stage,source_id,team_id,score,reason)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [tournamentId, userId, item.stage, item.sourceId, item.teamId, item.score, item.reason],
    );
  }
  const scoreFor = (stage: PredictionStage) => breakdowns
    .filter((item) => item.stage === stage)
    .reduce((total, item) => total + item.score, 0);
  const groupScore = scoreFor("group");
  const quarterfinalScore = scoreFor("quarterfinal");
  const semifinalScore = scoreFor("semifinal");
  const finalScore = scoreFor("final");
  const totalScore = groupScore + quarterfinalScore + semifinalScore + finalScore;
  const coinTier = getCoinTier(totalScore, true);
  await client.query(
    `INSERT INTO user_event_scores
       (tournament_id,user_id,group_score,quarterfinal_score,semifinal_score,final_score,total_score,coin_tier)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (tournament_id,user_id) DO UPDATE SET
       group_score=EXCLUDED.group_score,quarterfinal_score=EXCLUDED.quarterfinal_score,
       semifinal_score=EXCLUDED.semifinal_score,final_score=EXCLUDED.final_score,
       total_score=EXCLUDED.total_score,coin_tier=EXCLUDED.coin_tier,last_calculated_at=NOW()`,
    [tournamentId, userId, groupScore, quarterfinalScore, semifinalScore, finalScore, totalScore, coinTier],
  );
  await evaluateShanghaiPickemFinalHonors({ client, userId, tournamentId, totalScore, participated });
  return { groupScore, quarterfinalScore, semifinalScore, finalScore, totalScore, coinTier };
}

export async function recalculateUserEventScore(eventId: string, userId: string) {
  const pool = getDatabasePool();
  if (!pool) throw new PredictionError("数据库不可用。", 503);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const event = await client.query("SELECT 1 FROM tournaments WHERE id=$1 FOR SHARE", [eventId]);
    if (!event.rowCount) throw new PredictionError("赛事不存在。", 404);
    const user = await client.query("SELECT 1 FROM auth_users WHERE id=$1", [userId]);
    if (!user.rowCount) throw new PredictionError("用户不存在。", 404);
    const score = await recalculateUserEventScoreWithClient(client, eventId, userId);
    await client.query("COMMIT");
    return score;
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

export async function recalculateEventScores(eventId: string) {
  const pool = getDatabasePool();
  if (!pool) throw new PredictionError("数据库不可用。", 503);
  const users = await pool.query<{ user_id: string }>(
    `SELECT user_id FROM group_predictions WHERE tournament_id=$1
     UNION SELECT user_id FROM knockout_predictions WHERE tournament_id=$1
     UNION SELECT user_id FROM user_event_scores WHERE tournament_id=$1`,
    [eventId],
  );
  for (const row of users.rows) await recalculateUserEventScore(eventId, row.user_id);
  return { recalculated: users.rows.length };
}

export async function getMyEventScore(slug: string, session: AccountSession) {
  const pool = getDatabasePool();
  if (!pool) throw new PredictionError("预测服务暂时不可用。", 503);
  const tournament = await tournamentRow(slug, pool);
  const score = await recalculateUserEventScore(tournament.id, session.user.id);
  const breakdowns = await pool.query<{
    stage: PredictionStage; source_id: string; team_id: string; team_name: string; score: number; reason: string; calculated_at: Date;
  }>(
    `SELECT breakdown.stage,breakdown.source_id,breakdown.team_id,team.name AS team_name,
       breakdown.score,breakdown.reason,breakdown.calculated_at
     FROM score_breakdowns breakdown JOIN teams team ON team.id=breakdown.team_id
     WHERE breakdown.tournament_id=$1 AND breakdown.user_id=$2
     ORDER BY CASE breakdown.stage WHEN 'group' THEN 1 WHEN 'quarterfinal' THEN 2 WHEN 'semifinal' THEN 3 ELSE 4 END,breakdown.source_id`,
    [tournament.id, session.user.id],
  );
  return {
    ...score,
    breakdowns: breakdowns.rows.map((row) => ({
      stage: row.stage,
      sourceId: row.source_id,
      teamId: row.team_id,
      teamName: row.team_name,
      score: row.score,
      reason: row.reason,
      calculatedAt: row.calculated_at.toISOString(),
    })),
  };
}

export async function savePredictionStageWindow(
  slug: string,
  stage: Exclude<PredictionStage, "group">,
  openAt: string,
  lockAt: string,
) {
  const open = new Date(openAt);
  const lock = new Date(lockAt);
  if (Number.isNaN(open.getTime()) || Number.isNaN(lock.getTime()) || lock <= open) {
    throw new PredictionError("阶段开放和截止时间无效。");
  }
  const pool = getDatabasePool()!;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const tournament = await client.query<{ id: string; status: string }>(
      "SELECT id,status FROM tournaments WHERE slug=$1 FOR UPDATE",
      [slug],
    );
    const current = tournament.rows[0];
    if (!current) throw new PredictionError("赛事不存在。", 404);
    if (current.status !== "published") throw new PredictionError("赛事尚未发布。", 409);
    const updated = await client.query(
      `UPDATE prediction_stages SET prediction_open_at=$3,prediction_lock_at=$4,status='open',updated_at=NOW()
       WHERE tournament_id=$1 AND stage=$2
         AND (prediction_lock_at IS NULL OR prediction_lock_at>NOW())`,
      [current.id, stage, open, lock],
    );
    if (!updated.rowCount) throw new PredictionError("该阶段已经锁定，不能重新开放。", 409, "PREDICTION_LOCKED");
    await client.query("COMMIT");
    return { saved: true };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

export async function saveKnockoutResults(
  slug: string,
  actor: string,
  stage: Exclude<PredictionStage, "group">,
  teamIds: string[],
) {
  const expected = KNOCKOUT_RESULT_COUNTS[stage];
  if (teamIds.length !== expected || new Set(teamIds).size !== expected) throw new PredictionError("赛果队伍数量无效。");
  const pool = getDatabasePool()!;
  const client = await pool.connect();
  let tournamentId = "";
  try {
    await client.query("BEGIN");
    const tournament = await tournamentRow(slug, client);
    tournamentId = tournament.id;
    const stageWindow = await readStageWindows(client, tournament.id);
    const current = stageWindow.find((item) => item.stage === stage);
    if (!current?.predictionLockAt || new Date(current.predictionLockAt) > tournament.server_now) {
      throw new PredictionError("只能在本阶段预测截止后录入赛果。", 409);
    }
    const eligible = await eligibleTeamIds(client, tournament.id, stage);
    if (eligible.length !== knockoutEligibleCounts[stage] || teamIds.some((teamId) => !eligible.includes(teamId))) {
      throw new PredictionError("赛果队伍不属于当前阶段。");
    }
    await client.query("DELETE FROM knockout_results WHERE tournament_id=$1 AND stage=$2", [tournament.id, stage]);
    for (const teamId of [...teamIds].sort()) {
      await client.query(
        `INSERT INTO knockout_results (tournament_id,stage,team_id,updated_by) VALUES ($1,$2,$3,$4)`,
        [tournament.id, stage, teamId, actor],
      );
    }
    await client.query(
      "UPDATE prediction_stages SET status='scored',updated_at=NOW() WHERE tournament_id=$1 AND stage=$2",
      [tournament.id, stage],
    );
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
  await recalculateEventScores(tournamentId);
  return { saved: true, recalculated: true };
}
