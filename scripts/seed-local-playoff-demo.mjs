import { createHash, randomInt } from "node:crypto";
import pg from "pg";

process.loadEnvFile(".env.local");
const databaseUrl = new URL(process.env.DATABASE_URL ?? "");
if (databaseUrl.hostname !== "127.0.0.1" || databaseUrl.port !== "55432" || databaseUrl.pathname !== "/niuren") {
  throw new Error("模拟数据只允许写入 127.0.0.1:55432/niuren。");
}

const tournamentId = "champions-shanghai-2026";
const demoUserId = createHash("sha256").update("niuren-local-playoff-demo-user").digest("hex");
const demoInteractionHash = createHash("sha256").update("niuren-local-playoff-demo-interaction").digest("hex");
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });

function shuffle(items) {
  for (let index = items.length - 1; index > 0; index--) {
    const target = randomInt(index + 1);
    [items[index], items[target]] = [items[target], items[index]];
  }
  return items;
}

await client.connect();
try {
  await client.query("BEGIN");
  const existing = await client.query(
    `SELECT (SELECT COUNT(*) FROM group_results WHERE tournament_id=$1)::integer AS groups,
            (SELECT COUNT(*) FROM playoff_bracket_seeds WHERE tournament_id=$1)::integer AS seeds,
            (SELECT COUNT(*) FROM playoff_match_predictions WHERE tournament_id=$1)::integer AS predictions,
            (SELECT COUNT(*) FROM playoff_match_results WHERE tournament_id=$1)::integer AS results`,
    [tournamentId],
  );
  if (Object.values(existing.rows[0]).some((count) => count > 0)) {
    throw new Error("本地赛事已有晋级结果、首轮席位或预测数据，已停止以免覆盖。");
  }

  const groups = await client.query(
    `SELECT group_table.id,group_table.name,team.id AS team_id,team.short_name
     FROM tournament_groups group_table
     JOIN tournament_group_teams membership ON membership.group_id=group_table.id
     JOIN teams team ON team.id=membership.team_id
     WHERE group_table.tournament_id=$1
     ORDER BY group_table.display_order,membership.display_order`,
    [tournamentId],
  );
  const byGroup = new Map();
  for (const row of groups.rows) {
    if (!byGroup.has(row.id)) byGroup.set(row.id, { name: row.name, teams: [] });
    byGroup.get(row.id).teams.push(row);
  }
  if (byGroup.size !== 4 || [...byGroup.values()].some((group) => group.teams.length !== 4)) {
    throw new Error("本地赛事需要四个完整小组，每组四支队伍。");
  }

  await client.query("INSERT INTO auth_identity_ids (id) VALUES ($1) ON CONFLICT DO NOTHING", [demoUserId]);
  await client.query(
    `INSERT INTO auth_users (id,name,email,"emailVerified","interactionHash")
     VALUES ($1,'本地模拟管理员','playoff-demo@local.invalid',TRUE,$2)
     ON CONFLICT (id) DO NOTHING`,
    [demoUserId, demoInteractionHash],
  );

  const selected = [];
  for (const [groupId, group] of byGroup) {
    const [first, second] = shuffle([...group.teams]).slice(0, 2);
    selected.push(first, second);
    await client.query(
      `INSERT INTO group_results (group_id,tournament_id,undefeated_qualified_team_id,second_qualified_team_id,updated_by)
       VALUES ($1,$2,$3,$4,'local-demo')`,
      [groupId, tournamentId, first.team_id, second.team_id],
    );
  }
  shuffle(selected);
  for (const [index, team] of selected.entries()) {
    await client.query(
      "INSERT INTO playoff_bracket_seeds (tournament_id,slot_key,team_id,updated_by) VALUES ($1,$2,$3,$4)",
      [tournamentId, `T${index + 1}`, team.team_id, demoUserId],
    );
  }

  await client.query(
    `UPDATE prediction_stages
     SET prediction_open_at=NOW()-INTERVAL '1 hour',prediction_lock_at=NOW()+INTERVAL '30 days',status='open',updated_at=NOW()
     WHERE tournament_id=$1 AND stage='quarterfinal'`,
    [tournamentId],
  );
  await client.query("UPDATE tournaments SET status='published',updated_at=NOW() WHERE id=$1", [tournamentId]);
  for (let index = 0; index < 4; index++) {
    await client.query(
      `INSERT INTO tournament_matches (id,tournament_id,stage,starts_at,team_a_id,team_b_id,best_of,display_order,updated_by)
       VALUES ($1,$2,'淘汰赛首轮',NOW()+INTERVAL '2 days'+$3::integer*INTERVAL '3 hours',$4,$5,3,$6,'local-demo')`,
      [`local-playoff-wb${index + 1}`, tournamentId, index, selected[index * 2].team_id, selected[index * 2 + 1].team_id, 60 + index],
    );
  }

  await client.query("COMMIT");
  console.log("本地模拟八强及首轮对阵：");
  for (let index = 0; index < 4; index++) {
    console.log(`WB${index + 1}: ${selected[index * 2].short_name} vs ${selected[index * 2 + 1].short_name}`);
  }
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  await client.end();
}
