import { createHash } from "node:crypto";
import pg from "pg";
import { deriveScoringSets, resolveBracket, SHANGHAI_PLAYOFF_BRACKET } from "../lib/shanghai-playoff-bracket.ts";

process.loadEnvFile(".env.local");
const databaseUrl = new URL(process.env.DATABASE_URL ?? "");
if (databaseUrl.hostname !== "127.0.0.1" || databaseUrl.port !== "55432" || databaseUrl.pathname !== "/niuren") {
  throw new Error("模拟统计只允许写入 127.0.0.1:55432/niuren。");
}

const tournamentId = "champions-shanghai-2026";
const participantCount = 64;
const client = new pg.Client({ connectionString: databaseUrl.href });
const hash = (value) => createHash("sha256").update(value).digest("hex");

// Reproducible sample choices make the chart stable across local database rebuilds.
let randomState = 20260926;
function random() {
  randomState ^= randomState << 13;
  randomState ^= randomState >>> 17;
  randomState ^= randomState << 5;
  return (randomState >>> 0) / 0x100000000;
}

const strengths = { edg: .85, loud: .77, xlg: .7, t1: .68, tl: .81, fut: .64, nrg: .75, g2: .73 };
function chooseWinner(teamA, teamB) {
  const chanceA = Math.max(.18, Math.min(.82, .5 + ((strengths[teamA] ?? .7) - (strengths[teamB] ?? .7)) * 1.5));
  return random() < chanceA ? teamA : teamB;
}

await client.connect();
try {
  await client.query("BEGIN");
  const seedRows = await client.query(
    "SELECT slot_key,team_id FROM playoff_bracket_seeds WHERE tournament_id=$1 ORDER BY slot_key",
    [tournamentId],
  );
  const seeds = Object.fromEntries(seedRows.rows.map(({ slot_key, team_id }) => [slot_key, team_id]));
  if (seedRows.rowCount !== 8 || new Set(Object.values(seeds)).size !== 8) {
    throw new Error("本地淘汰赛八强席位尚未准备好。");
  }

  const demoUserIds = Array.from({ length: participantCount }, (_, index) => hash(`niuren-local-playoff-stats-${index + 1}`));
  const existing = await client.query(
    "SELECT COUNT(*)::integer AS count FROM auth_users WHERE id=ANY($1::text[])",
    [demoUserIds],
  );
  if (existing.rows[0].count > 0) {
    throw new Error("模拟统计账号已存在；未覆盖现有预测数据。");
  }

  const champions = new Map();
  for (const [index, userId] of demoUserIds.entries()) {
    const picks = {};
    for (const definition of SHANGHAI_PLAYOFF_BRACKET) {
      const match = resolveBracket({ seeds, picks }).find(({ matchKey }) => matchKey === definition.matchKey);
      if (!match?.teamA || !match.teamB) throw new Error(`${definition.matchKey} 的参赛队伍尚未产生。`);
      picks[definition.matchKey] = chooseWinner(match.teamA, match.teamB);
    }
    const resolved = resolveBracket({ seeds, picks });
    const sets = deriveScoringSets(resolved);
    if (resolved.some((match) => !match.winner) || sets.finalFour.length !== 4 || sets.grandFinalists.length !== 2 || sets.champion.length !== 1) {
      throw new Error("模拟预测未形成完整淘汰赛对阵。");
    }

    await client.query("INSERT INTO auth_identity_ids (id) VALUES ($1)", [userId]);
    await client.query(
      `INSERT INTO auth_users (id,name,email,"emailVerified","interactionHash") VALUES ($1,$2,$3,TRUE,$4)`,
      [userId, `本地淘汰赛统计样本 ${index + 1}`, `playoff-stats-demo-${index + 1}@local.invalid`, hash(`account:${userId}`)],
    );
    const values = [];
    const params = [];
    for (const [matchIndex, match] of resolved.entries()) {
      const offset = matchIndex * 4;
      values.push(`($${offset + 1},$${offset + 2},$${offset + 3},$${offset + 4})`);
      params.push(userId, tournamentId, match.matchKey, match.winner);
    }
    await client.query(
      `INSERT INTO playoff_match_predictions (user_id,tournament_id,match_key,winner_team_id) VALUES ${values.join(",")}`,
      params,
    );
    const champion = sets.champion[0];
    champions.set(champion, (champions.get(champion) ?? 0) + 1);
  }
  await client.query("COMMIT");
  console.log(`已添加 ${participantCount} 份完整本地淘汰赛预测（${participantCount * SHANGHAI_PLAYOFF_BRACKET.length} 场），未写入实际赛果。`);
  console.log("模拟冠军预测：", Object.fromEntries([...champions].sort((a, b) => b[1] - a[1])));
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  await client.end();
}
