import "server-only";
import type { QueryResultRow } from "pg";
import { databaseConfigured, getDatabasePool } from "@/lib/database";

type VisitorCountRow = QueryResultRow & {
  visitor_count: string | number;
};

export function visitorCounterEnabled() {
  return process.env.VISITOR_COUNTER_ENABLED !== "false" && databaseConfigured();
}

export async function registerVisitor(deviceHash: string) {
  const pool = getDatabasePool();
  if (!pool || !visitorCounterEnabled()) throw new Error("访客统计尚未启用。");
  const result = await pool.query<VisitorCountRow>(
    `WITH inserted AS (
       INSERT INTO site_visitors (device_id_hash)
       VALUES ($1)
       ON CONFLICT (device_id_hash) DO NOTHING
       RETURNING 1
     ), updated AS (
       UPDATE site_visitor_stats
       SET visitor_count = visitor_count + (SELECT COUNT(*) FROM inserted),
           updated_at = CASE
             WHEN EXISTS (SELECT 1 FROM inserted) THEN NOW()
             ELSE updated_at
           END
       WHERE singleton_id = 1
       RETURNING visitor_count
     )
     SELECT visitor_count FROM updated`,
    [deviceHash],
  );
  const count = Number(result.rows[0]?.visitor_count);
  if (!Number.isSafeInteger(count) || count < 1) throw new Error("访客统计数据无效。");
  return count;
}
