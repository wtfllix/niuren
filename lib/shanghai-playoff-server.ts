import "server-only";
import type { PoolClient } from "pg";
import { accountInteractionHash } from "@/lib/auth";
import { accountSession, type AccountSession } from "@/lib/account-server";
import { getDatabasePool } from "@/lib/database";
import { lockInteractionWrite } from "@/lib/interaction-guard";
import {
  deriveScoringSets,
  getDescendantMatches,
  PlayoffBracketValidationError,
  resolveBracket,
  SHANGHAI_PLAYOFF_BRACKET,
  SHANGHAI_PLAYOFF_MATCH_KEYS,
  SHANGHAI_PLAYOFF_SEED_KEYS,
  isPlayoffMatchKey,
  validateCompleteBracket,
  validatePartialResults,
  type PlayoffMatchKey,
  type PlayoffPicks,
  type PlayoffSeedKey,
  type PlayoffSeeds,
} from "@/lib/shanghai-playoff-bracket";
import { evaluateShanghaiPickemParticipationHonors } from "@/lib/shanghai-pickem-honor-server";
import { derivePosterData, PosterTeamResolutionError } from "@/lib/shanghai-playoff-poster-data";
import {
  assertLiveSession,
  assertStageOpen,
  getMyEventScore,
  PredictionError,
  readStageWindows,
  recalculateEventScores,
} from "@/lib/shanghai-prediction-server";
import type { PlayoffPredictionStatItem, PlayoffPredictionStats, PredictionTeam } from "@/lib/shanghai-prediction-types";

type TournamentRow = {
  id: string;
  slug: string;
  name: string;
  status: "draft" | "published" | "archived";
  start_at: Date;
  end_at: Date;
  server_now: Date;
};

type SeedRow = { slot_key: PlayoffSeedKey; team_id: string; name: string; short_name: string; logo_path: string | null };
type PickRow = { match_key: PlayoffMatchKey; winner_team_id: string; updated_at: Date };
type TeamRow = { id: string; name: string; short_name: string; logo_path: string | null };
type PredictionStatsPickRow = { user_id: string; match_key: string; winner_team_id: string };

function team(row: TeamRow | SeedRow): PredictionTeam {
  return { id: "id" in row ? row.id : row.team_id, name: row.name, shortName: row.short_name, logo: row.logo_path };
}

async function readTournament(client: Pick<PoolClient, "query">, slug: string, lock = false) {
  const result = await client.query<TournamentRow>(
    `SELECT id,slug,name,status,start_at,end_at,NOW() AS server_now
     FROM tournaments WHERE slug=$1${lock ? " FOR UPDATE" : ""}`,
    [slug],
  );
  if (!result.rowCount) throw new PredictionError("赛事不存在。", 404);
  return result.rows[0];
}

async function readSeeds(client: Pick<PoolClient, "query">, tournamentId: string) {
  const result = await client.query<SeedRow>(
    `SELECT seed.slot_key,seed.team_id,team.name,team.short_name,team.logo_path
     FROM playoff_bracket_seeds seed JOIN teams team ON team.id=seed.team_id
     WHERE seed.tournament_id=$1 ORDER BY seed.slot_key`,
    [tournamentId],
  );
  return result.rows;
}

function seedMap(rows: SeedRow[]): PlayoffSeeds {
  return Object.fromEntries(rows.map((row) => [row.slot_key, row.team_id])) as PlayoffSeeds;
}

async function readPlayoffPicks(client: Pick<PoolClient, "query">, tournamentId: string, userId: string) {
  const result = await client.query<PickRow>(
    `SELECT match_key,winner_team_id,updated_at FROM playoff_match_predictions
     WHERE tournament_id=$1 AND user_id=$2 ORDER BY id`,
    [tournamentId, userId],
  );
  return result.rows;
}

async function readPlayoffResults(client: Pick<PoolClient, "query">, tournamentId: string) {
  const result = await client.query<Omit<PickRow, "updated_at"> & { updated_at: Date }>(
    `SELECT match_key,winner_team_id,updated_at FROM playoff_match_results
     WHERE tournament_id=$1 ORDER BY updated_at,match_key`,
    [tournamentId],
  );
  return result.rows;
}

function picksMap(rows: Array<Pick<PickRow, "match_key" | "winner_team_id">>): PlayoffPicks {
  return Object.fromEntries(rows.map((row) => [row.match_key, row.winner_team_id])) as PlayoffPicks;
}

async function readQualifiedTeams(client: Pick<PoolClient, "query">, tournamentId: string) {
  const result = await client.query<TeamRow>(
    `SELECT DISTINCT team.id,team.name,team.short_name,team.logo_path
     FROM teams team JOIN (
       SELECT undefeated_qualified_team_id AS team_id FROM group_results WHERE tournament_id=$1
       UNION SELECT second_qualified_team_id FROM group_results WHERE tournament_id=$1
     ) qualified ON qualified.team_id=team.id ORDER BY team.short_name`,
    [tournamentId],
  );
  return result.rows.map(team);
}

async function resolveAdminUserId(client: Pick<PoolClient, "query">, email: string) {
  const result = await client.query<{ id: string }>("SELECT id FROM auth_users WHERE LOWER(email)=LOWER($1) LIMIT 1", [email]);
  if (!result.rowCount) throw new PredictionError("管理员邮箱尚未绑定站内账号，无法记录操作人。", 409, "ADMIN_ACCOUNT_REQUIRED");
  return result.rows[0].id;
}

function bracketError(error: unknown) {
  if (error instanceof PlayoffBracketValidationError) {
    return new PredictionError(error.message, 400, error.code);
  }
  return error;
}

export async function getPlayoffState(slug: string, headers: Headers) {
  const pool = getDatabasePool();
  if (!pool) throw new PredictionError("预测服务暂时不可用。", 503);
  const session = await accountSession(headers);
  const tournament = await readTournament(pool, slug);
  const [seedRows, resultRows, predictionRows, stages, qualifiedTeams, participantResult] = await Promise.all([
    readSeeds(pool, tournament.id),
    readPlayoffResults(pool, tournament.id),
    session ? readPlayoffPicks(pool, tournament.id, session.user.id) : Promise.resolve([]),
    readStageWindows(pool, tournament.id),
    readQualifiedTeams(pool, tournament.id),
    pool.query<{ count: number }>("SELECT COUNT(DISTINCT user_id)::integer AS count FROM playoff_match_predictions WHERE tournament_id=$1", [tournament.id]),
  ]);
  const seeds = seedMap(seedRows);
  const predictions = picksMap(predictionRows);
  const actualResults = picksMap(resultRows);
  const predictionMatches = resolveBracket({ seeds, picks: predictions });
  const actualMatches = resolveBracket({ seeds, picks: actualResults });
  const actualByKey = new Map(actualMatches.map((match) => [match.matchKey, match]));
  const teams = new Map<string, PredictionTeam>();
  for (const row of seedRows) teams.set(row.team_id, team(row));
  for (const item of qualifiedTeams) teams.set(item.id, item);
  let myPredictionComplete = false;
  if (seedRows.length === 8 && predictionRows.length === 14) {
    try { validateCompleteBracket({ seeds, picks: predictions }); myPredictionComplete = true; } catch { /* incomplete or stale */ }
  }
  const score = session ? await getMyEventScore(slug, session) : null;
  const actualSets = deriveScoringSets(actualMatches);
  const predictionStage = stages.find((stage) => stage.stage === "quarterfinal");
  return {
    tournament: {
      id: tournament.id,
      slug: tournament.slug,
      name: tournament.name,
      status: tournament.status,
      startAt: tournament.start_at.toISOString(),
      endAt: tournament.end_at.toISOString(),
    },
    serverTime: tournament.server_now.toISOString(),
    predictionWindow: {
      openAt: predictionStage?.predictionOpenAt ?? null,
      lockAt: predictionStage?.predictionLockAt ?? null,
      status: predictionStage?.status ?? "upcoming",
      canModify: predictionStage?.canModify ?? false,
    },
    seedStatus: { ready: seedRows.length === 8, count: seedRows.length },
    seeds: SHANGHAI_PLAYOFF_SEED_KEYS.flatMap((slotKey) => {
      const row = seedRows.find((candidate) => candidate.slot_key === slotKey);
      return row ? [{ slotKey, team: team(row) }] : [];
    }),
    qualifiedTeams,
    matches: predictionMatches.map((match) => {
      const actual = actualByKey.get(match.matchKey);
      return {
        matchKey: match.matchKey,
        teamA: match.teamA ? teams.get(match.teamA) ?? null : null,
        teamB: match.teamB ? teams.get(match.teamB) ?? null : null,
        myPrediction: match.winner ? teams.get(match.winner) ?? null : null,
        actualTeamA: actual?.teamA ? teams.get(actual.teamA) ?? null : null,
        actualTeamB: actual?.teamB ? teams.get(actual.teamB) ?? null : null,
        actualWinner: actual?.winner ? teams.get(actual.winner) ?? null : null,
      };
    }),
    myPredictionComplete,
    myPredictionUpdatedAt: predictionRows.reduce<Date | null>((latest, row) => !latest || row.updated_at > latest ? row.updated_at : latest, null)?.toISOString() ?? null,
    participantCount: participantResult.rows[0]?.count ?? 0,
    authenticated: Boolean(session),
    score,
    scoringStatus: {
      finalFourReady: actualSets.finalFour.length === 4,
      grandFinalistsReady: actualSets.grandFinalists.length === 2,
      championReady: actualSets.champion.length === 1,
    },
  };
}

export async function getPlayoffPredictionStats(slug: string): Promise<PlayoffPredictionStats> {
  const empty = (): PlayoffPredictionStats => ({ participantCount: 0, finalFour: [], grandFinalists: [], champion: [] });
  const pool = getDatabasePool();
  if (!pool) throw new PredictionError("预测服务暂时不可用。", 503);
  const tournament = await readTournament(pool, slug);
  const seedRows = await readSeeds(pool, tournament.id);
  if (seedRows.length !== 8 || new Set(seedRows.map((row) => row.team_id)).size !== 8) return empty();

  const rows = await pool.query<PredictionStatsPickRow>(
    `SELECT user_id,match_key,winner_team_id FROM playoff_match_predictions
     WHERE tournament_id=$1 ORDER BY user_id,match_key`,
    [tournament.id],
  );
  const byUser = new Map<string, { picks: PlayoffPicks; invalid: boolean }>();
  for (const row of rows.rows) {
    const entry = byUser.get(row.user_id) ?? { picks: {} as PlayoffPicks, invalid: false };
    if (isPlayoffMatchKey(row.match_key)) entry.picks[row.match_key] = row.winner_team_id;
    else entry.invalid = true;
    byUser.set(row.user_id, entry);
  }

  const zeroCounts = () => new Map(seedRows.map((row) => [row.team_id, 0]));
  const counts = { finalFour: zeroCounts(), grandFinalists: zeroCounts(), champion: zeroCounts() };
  const add = (target: Map<string, number>, teamId: string) => target.set(teamId, (target.get(teamId) ?? 0) + 1);
  let participantCount = 0;
  const seeds = seedMap(seedRows);
  for (const { picks, invalid } of byUser.values()) {
    if (invalid || Object.keys(picks).length !== SHANGHAI_PLAYOFF_MATCH_KEYS.length) continue;
    try {
      const resolved = resolveBracket({ seeds, picks });
      if (resolved.some((match) => !match.teamA || !match.teamB || !match.winner)) continue;
      const sets = deriveScoringSets(resolved);
      if (sets.finalFour.length !== 4 || sets.grandFinalists.length !== 2 || sets.champion.length !== 1) continue;
      participantCount += 1;
      for (const teamId of sets.finalFour) add(counts.finalFour, teamId);
      for (const teamId of sets.grandFinalists) add(counts.grandFinalists, teamId);
      for (const teamId of sets.champion) add(counts.champion, teamId);
    } catch { /* Ignore malformed historical predictions without hiding valid participants. */ }
  }
  const sorted = (target: Map<string, number>): PlayoffPredictionStatItem[] => [...target].map(([teamId, count]) => ({ teamId, count }))
    .sort((a, b) => b.count - a.count || (a.teamId < b.teamId ? -1 : a.teamId > b.teamId ? 1 : 0));
  if (participantCount === 0) return empty();
  return { participantCount, finalFour: sorted(counts.finalFour), grandFinalists: sorted(counts.grandFinalists), champion: sorted(counts.champion) };
}

export async function getMyPlayoffPosterPrediction(slug: string, session: AccountSession) {
  const pool = getDatabasePool();
  if (!pool) throw new PredictionError("预测服务暂时不可用。", 503);
  const tournament = await readTournament(pool, slug);
  const [seedRows, predictionRows] = await Promise.all([
    readSeeds(pool, tournament.id),
    readPlayoffPicks(pool, tournament.id, session.user.id),
  ]);
  if (!predictionRows.length) throw new PredictionError("淘汰赛预测不存在。", 404);
  if (predictionRows.length !== SHANGHAI_PLAYOFF_MATCH_KEYS.length) {
    throw new PredictionError("淘汰赛预测尚未完成。", 400, "INCOMPLETE_BRACKET");
  }
  let data;
  try {
    data = derivePosterData({
      seeds: seedMap(seedRows),
      picks: picksMap(predictionRows),
      teams: seedRows.map(team),
    });
  } catch (error) {
    if (error instanceof PosterTeamResolutionError) {
      console.error("上海淘汰赛海报战队数据缺失", { teamId: error.teamId });
      throw new PredictionError("战队数据暂时无法解析。", 500, "POSTER_TEAM_NOT_FOUND");
    }
    if (error instanceof PlayoffBracketValidationError) throw new PredictionError("淘汰赛预测尚未完成。", 400, "INCOMPLETE_BRACKET");
    throw error;
  }
  const updatedAt = predictionRows.reduce<Date>((latest, row) => row.updated_at > latest ? row.updated_at : latest, predictionRows[0].updated_at).toISOString();
  return { data, updatedAt, predictionId: session.user.id };
}

export async function savePlayoffBracket(slug: string, session: AccountSession, picks: PlayoffPicks) {
  const pool = getDatabasePool();
  if (!pool) throw new PredictionError("预测服务暂时不可用。", 503);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await lockInteractionWrite(client, accountInteractionHash(session.user.id));
    await assertLiveSession(client, session);
    const tournament = await readTournament(client, slug, true);
    if (tournament.status !== "published") throw new PredictionError("预测尚未开放。", 409, "PREDICTION_NOT_OPEN");
    await assertStageOpen(client, tournament.id, "quarterfinal");
    const seedRows = await readSeeds(client, tournament.id);
    if (seedRows.length !== 8) throw new PredictionError("八强首轮对阵尚未完整配置。", 409, "PLAYOFF_SEEDS_NOT_READY");
    let resolved;
    try { resolved = validateCompleteBracket({ seeds: seedMap(seedRows), picks }); }
    catch (error) { throw bracketError(error); }
    const sets = deriveScoringSets(resolved);
    if (sets.finalFour.length !== 4 || sets.grandFinalists.length !== 2 || sets.champion.length !== 1) {
      throw new PredictionError("淘汰赛预测未完整派生。", 400, "INCOMPLETE_BRACKET");
    }
    await client.query("DELETE FROM playoff_match_predictions WHERE tournament_id=$1 AND user_id=$2", [tournament.id, session.user.id]);
    for (const match of resolved) {
      await client.query(
        `INSERT INTO playoff_match_predictions (user_id,tournament_id,match_key,winner_team_id)
         VALUES ($1,$2,$3,$4)`,
        [session.user.id, tournament.id, match.matchKey, match.winner],
      );
    }
    await client.query("DELETE FROM knockout_predictions WHERE tournament_id=$1 AND user_id=$2", [tournament.id, session.user.id]);
    for (const [stage, teamIds] of [["quarterfinal", sets.finalFour], ["semifinal", sets.grandFinalists], ["final", sets.champion]] as const) {
      for (const [index, teamId] of [...teamIds].sort().entries()) {
        await client.query(
          `INSERT INTO knockout_predictions (user_id,tournament_id,stage,slot,team_id)
           VALUES ($1,$2,$3,$4,$5)`,
          [session.user.id, tournament.id, stage, index + 1, teamId],
        );
      }
    }
    const { newHonors } = await evaluateShanghaiPickemParticipationHonors({
      client, userId: session.user.id, tournamentId: tournament.id, stage: "quarterfinal",
    });
    await client.query("COMMIT");
    return { saved: true, matchCount: resolved.length, scoringSets: sets, newHonors };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

export async function savePlayoffSeeds(slug: string, actorEmail: string, seeds: Record<PlayoffSeedKey, string>) {
  const values = SHANGHAI_PLAYOFF_SEED_KEYS.map((key) => seeds[key]);
  if (values.some((value) => !value) || new Set(values).size !== 8) throw new PredictionError("必须配置八支不同的晋级队伍。");
  const pool = getDatabasePool();
  if (!pool) throw new PredictionError("数据库不可用。", 503);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const tournament = await readTournament(client, slug, true);
    const actorId = await resolveAdminUserId(client, actorEmail);
    const qualified = await readQualifiedTeams(client, tournament.id);
    if (qualified.length !== 8) throw new PredictionError("小组赛尚未产生完整的八支晋级队伍。", 409, "GROUP_RESULTS_INCOMPLETE");
    const qualifiedIds = new Set(qualified.map((item) => item.id));
    if (values.some((teamId) => !qualifiedIds.has(teamId))) throw new PredictionError("首轮对阵只能使用小组赛最终晋级的八支队伍。", 400, "INVALID_PLAYOFF_SEED");
    const existing = await readSeeds(client, tournament.id);
    const unchanged = existing.length === 8 && SHANGHAI_PLAYOFF_SEED_KEYS.every((slotKey) => existing.find((row) => row.slot_key === slotKey)?.team_id === seeds[slotKey]);
    if (unchanged) { await client.query("COMMIT"); return { saved: true, unchanged: true }; }
    const used = await client.query<{ count: number }>(
      `SELECT ((SELECT COUNT(*) FROM playoff_match_predictions WHERE tournament_id=$1)
        + (SELECT COUNT(*) FROM playoff_match_results WHERE tournament_id=$1))::integer AS count`,
      [tournament.id],
    );
    if ((used.rows[0]?.count ?? 0) > 0) {
      throw new PredictionError("淘汰赛已经产生用户预测或实际赛果，不能再修改首轮对阵。", 409, "PLAYOFF_BRACKET_ALREADY_USED");
    }
    await client.query("DELETE FROM playoff_bracket_seeds WHERE tournament_id=$1", [tournament.id]);
    for (const slotKey of SHANGHAI_PLAYOFF_SEED_KEYS) {
      await client.query(
        `INSERT INTO playoff_bracket_seeds (tournament_id,slot_key,team_id,updated_by)
         VALUES ($1,$2,$3,$4)`,
        [tournament.id, slotKey, seeds[slotKey], actorId],
      );
    }
    await client.query("COMMIT");
    return { saved: true, unchanged: false };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

async function replaceKnockoutResultCache(
  client: PoolClient,
  tournamentId: string,
  stage: "quarterfinal" | "semifinal" | "final",
  teamIds: string[],
  actorId: string,
) {
  await client.query("DELETE FROM knockout_results WHERE tournament_id=$1 AND stage=$2", [tournamentId, stage]);
  for (const teamId of [...teamIds].sort()) {
    await client.query(
      `INSERT INTO knockout_results (tournament_id,stage,team_id,updated_by)
       VALUES ($1,$2,$3,$4)`,
      [tournamentId, stage, teamId, actorId],
    );
  }
}

export async function savePlayoffMatchResult(
  slug: string,
  actorEmail: string,
  input: { matchKey: PlayoffMatchKey; winnerTeamId: string },
) {
  if (!(SHANGHAI_PLAYOFF_MATCH_KEYS as readonly string[]).includes(input.matchKey)) throw new PredictionError("淘汰赛场次无效。");
  const pool = getDatabasePool();
  if (!pool) throw new PredictionError("数据库不可用。", 503);
  const client = await pool.connect();
  let shouldRecalculate = false;
  try {
    await client.query("BEGIN");
    const tournament = await readTournament(client, slug, true);
    const actorId = await resolveAdminUserId(client, actorEmail);
    const stages = await readStageWindows(client, tournament.id);
    const window = stages.find((stage) => stage.stage === "quarterfinal");
    const definition = SHANGHAI_PLAYOFF_BRACKET.find((match) => match.matchKey === input.matchKey)!;
    const firstRound = definition.sourceA.type === "seed" && definition.sourceB.type === "seed";
    const predictionLocked = Boolean(window?.predictionLockAt && new Date(window.predictionLockAt) <= tournament.server_now);
    // The first round can finish while this event's extended prediction window
    // is still open. Its known results must not freeze users' own picks.
    if (!predictionLocked && !(firstRound && tournament.status === "published" && window?.status === "open")) {
      throw new PredictionError("首轮赛果可在预测开放期间录入，其余赛果须在预测截止后录入。", 409, "PREDICTION_NOT_LOCKED");
    }
    const seedRows = await readSeeds(client, tournament.id);
    if (seedRows.length !== 8) throw new PredictionError("八强首轮对阵尚未完整配置。", 409, "PLAYOFF_SEEDS_NOT_READY");
    const existingRows = await readPlayoffResults(client, tournament.id);
    const currentResult = existingRows.find((row) => row.match_key === input.matchKey);
    if (currentResult?.winner_team_id === input.winnerTeamId) {
      const currentResolved = resolveBracket({ seeds: seedMap(seedRows), picks: picksMap(existingRows) });
      await client.query("COMMIT");
      return {
        saved: true,
        unchanged: true,
        matchKey: input.matchKey,
        scoringSets: deriveScoringSets(currentResolved),
        recalculated: false,
      };
    }
    if (currentResult) {
      const descendants = new Set(getDescendantMatches(input.matchKey));
      const consumedBy = existingRows
        .map((row) => row.match_key)
        .filter((matchKey) => descendants.has(matchKey));
      if (consumedBy.length) {
        throw new PredictionError(
          `该比赛结果已经影响后续比赛，不能直接修改。（已存在后续赛果：${consumedBy.join("、")}）`,
          409,
          "PLAYOFF_RESULT_ALREADY_CONSUMED",
        );
      }
    }
    const candidate = { ...picksMap(existingRows), [input.matchKey]: input.winnerTeamId };
    let resolved;
    try { resolved = validatePartialResults({ seeds: seedMap(seedRows), results: candidate }); }
    catch (error) { throw bracketError(error); }
    await client.query(
      `INSERT INTO playoff_match_results (tournament_id,match_key,winner_team_id,updated_by)
       VALUES ($1,$2,$3,$4) ON CONFLICT (tournament_id,match_key) DO UPDATE SET
         winner_team_id=EXCLUDED.winner_team_id,updated_by=EXCLUDED.updated_by,updated_at=NOW()`,
      [tournament.id, input.matchKey, input.winnerTeamId, actorId],
    );
    const sets = deriveScoringSets(resolved);
    if (sets.finalFour.length === 4) {
      await replaceKnockoutResultCache(client, tournament.id, "quarterfinal", sets.finalFour, actorId);
      shouldRecalculate = true;
    }
    if (sets.grandFinalists.length === 2) {
      await replaceKnockoutResultCache(client, tournament.id, "semifinal", sets.grandFinalists, actorId);
      shouldRecalculate = true;
    }
    if (sets.champion.length === 1) {
      await replaceKnockoutResultCache(client, tournament.id, "final", sets.champion, actorId);
      shouldRecalculate = true;
    }
    await client.query("COMMIT");
    if (shouldRecalculate) await recalculateEventScores(tournament.id);
    return { saved: true, unchanged: false, matchKey: input.matchKey, scoringSets: sets, recalculated: shouldRecalculate };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

export async function getPlayoffAdminState(slug: string) {
  return getPlayoffState(slug, new Headers());
}
