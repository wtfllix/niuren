import "server-only";
import type { PoolClient } from "pg";
import { accountInteractionHash } from "@/lib/auth";
import { accountSession, type AccountSession } from "@/lib/account-server";
import { getDatabasePool } from "@/lib/database";
import { lockInteractionWrite } from "@/lib/interaction-guard";
import { scoreGroup, type GroupPrediction, type GroupResult, type PredictionGroup, type PredictionTeam, type TournamentMatch, type TournamentMatchStatus, type TournamentPhase } from "@/lib/shanghai-prediction-types";

export class PredictionError extends Error {
  constructor(message: string, public status = 400) { super(message); }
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
};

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
      group = { id: row.group_id, name: row.group_name, participantCount: counts.get(row.group_id) ?? 0, teams: [] };
      groups.set(row.group_id, group);
    }
    if (row.team_id && row.team_name && row.short_name) {
      group.teams.push({ id: row.team_id, name: row.team_name, shortName: row.short_name, logo: row.logo_path });
    }
  }
  return [...groups.values()];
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
  const [groupRows, countRows, participantRows, results, predictions, matches] = await Promise.all([
    pool.query<GroupTeamRow>(
      `SELECT g.id AS group_id,g.name AS group_name,g.display_order AS group_order,
        t.id AS team_id,t.name AS team_name,t.short_name,t.logo_path,gt.display_order AS team_order
       FROM tournament_groups g
       LEFT JOIN tournament_group_teams gt ON gt.group_id=g.id
       LEFT JOIN teams t ON t.id=gt.team_id
       WHERE g.tournament_id=$1 ORDER BY g.display_order,gt.display_order`, [tournament.id],
    ),
    pool.query<{ group_id: string; count: number }>(
      `SELECT g.id AS group_id,COUNT(p.id)::integer AS count FROM tournament_groups g
       LEFT JOIN group_predictions p ON p.group_id=g.id
       WHERE g.tournament_id=$1 GROUP BY g.id`, [tournament.id],
    ),
    pool.query<{ count: number }>(
      "SELECT COUNT(DISTINCT user_id)::integer AS count FROM group_predictions WHERE tournament_id=$1", [tournament.id],
    ),
    readResults(pool, tournament.id),
    session ? readPredictions(pool, tournament.id, session.user.id) : Promise.resolve([]),
    readMatches(pool, tournament.id),
  ]);
  const counts = new Map(countRows.rows.map((row) => [row.group_id, row.count]));
  const groups = buildGroups(groupRows.rows, counts);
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
    matches,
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

async function assertLiveSession(client: PoolClient, session: AccountSession) {
  const valid = await client.query(
    `SELECT 1 FROM auth_users account JOIN auth_sessions session ON session."userId"=account.id
     WHERE account.id=$1 AND session.id=$2 AND session."expiresAt">NOW() AND NOT account.banned`,
    [session.user.id, session.session.id],
  );
  if (!valid.rowCount) throw new PredictionError("登录已失效，请重新登录。", 401);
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
    if (current.status !== "published" || !current.prediction_lock_at) throw new PredictionError("预测尚未开放。", 409);
    if (current.server_now >= current.prediction_lock_at) throw new PredictionError("预测已截止。", 409);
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
    await client.query("COMMIT");
    const row = saved.rows[0];
    return { groupId: row.group_id, undefeatedTeamId: row.undefeated_team_id, qualifiedTeamId: row.qualified_team_id, updatedAt: row.updated_at.toISOString() };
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
    await client.query("COMMIT");
    return { saved: true };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

export async function publishTournament(slug: string, actor: string) {
  const result = await getDatabasePool()!.query(
    `UPDATE tournaments tournament SET status='published',updated_by=$2,updated_at=NOW()
     WHERE slug=$1 AND status<>'archived' AND prediction_lock_at>NOW()
       AND (SELECT COUNT(*) FROM tournament_group_teams WHERE tournament_id=tournament.id)=16
       AND (SELECT COUNT(*) FROM tournament_groups g WHERE g.tournament_id=tournament.id
         AND (SELECT COUNT(*) FROM tournament_group_teams gt WHERE gt.group_id=g.id)=4)=4
     RETURNING id`, [slug, actor],
  );
  if (!result.rowCount) throw new PredictionError("请先配置完整分组和未来的截止时间。", 409);
  return { published: true };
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
  return { saved: true };
}
