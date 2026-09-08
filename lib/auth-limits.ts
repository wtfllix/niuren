import "server-only";
import { createHmac } from "node:crypto";
import { getDatabasePool } from "@/lib/database";
import { requiredAuthSetting } from "@/lib/auth-config";

export class AuthLimitError extends Error {
  constructor(public retryAfter: number) { super("请求太频繁，请稍后重试。"); }
}

export async function consumeAuthLimits(email: string, ip: string, sending: boolean) {
  const hash = (value: string) => createHmac("sha256", requiredAuthSetting("BETTER_AUTH_SECRET")).update(value).digest("hex");
  const rules = sending
    ? [[`send:email:minute:${hash(email)}`, 60, 1], [`send:email:hour:${hash(email)}`, 3600, 10], [`send:email:day:${hash(email)}`, 86400, 30], [`send:ip:hour:${hash(ip)}`, 3600, 30], [`send:ip:day:${hash(ip)}`, 86400, 100]] as const
    : [[`verify:email:${hash(email)}`, 600, 15], [`verify:ip:${hash(ip)}`, 600, 50]] as const;
  const pool = getDatabasePool();
  if (!pool) throw new Error("Database unavailable");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const [key, seconds, maximum] of [...rules].sort((a, b) => a[0].localeCompare(b[0]))) {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 12))", [key]);
      const result = await client.query<{ count: number; retry: number }>(
        `INSERT INTO auth_request_limits (key, count, expires_at) VALUES ($1, 1, NOW() + $2 * INTERVAL '1 second')
         ON CONFLICT (key) DO UPDATE SET
           count = CASE WHEN auth_request_limits.expires_at <= NOW() THEN 1 ELSE auth_request_limits.count + 1 END,
           expires_at = CASE WHEN auth_request_limits.expires_at <= NOW() THEN EXCLUDED.expires_at ELSE auth_request_limits.expires_at END
         RETURNING count, CEIL(EXTRACT(EPOCH FROM expires_at - NOW()))::integer AS retry`, [key, seconds],
      );
      if (result.rows[0].count > maximum) throw new AuthLimitError(result.rows[0].retry);
    }
    await client.query("DELETE FROM auth_request_limits WHERE expires_at < NOW() - INTERVAL '1 day'");
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}
