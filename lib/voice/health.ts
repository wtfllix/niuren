import { getDatabasePool } from "../database-pool.ts";
const pool=getDatabasePool();
if (!pool) process.exitCode=1;
else {
  try {
    const result=await pool.query("SELECT 1 FROM voice_worker_sessions WHERE guild_id=$1 AND updated_at>NOW()-INTERVAL '2 minutes'",[process.env.KOOK_GUILD_ID]);
    if (!result.rowCount) process.exitCode=1;
  } catch {process.exitCode=1;}
  finally {await pool.end();}
}
