import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { getDatabasePool } from "@/lib/database";
import type { PoolClient } from "pg";

const tokenPattern = /^niu_live_[A-Za-z0-9_-]{43}$/;

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function validLiveCheckinTokenFormat(token: string) {
  return tokenPattern.test(token);
}

export async function getLiveCheckinTokenStatus(userId: string) {
  const result = await getDatabasePool()!.query<{ created_at: Date; updated_at: Date }>(
    "SELECT created_at, updated_at FROM account_live_checkin_tokens WHERE user_id=$1", [userId],
  );
  const row = result.rows[0];
  return row ? { configured: true, createdAt: row.created_at, updatedAt: row.updated_at } : { configured: false };
}

export async function createOrRotateLiveCheckinToken(userId: string) {
  const token = `niu_live_${randomBytes(32).toString("base64url")}`;
  await getDatabasePool()!.query(
    `INSERT INTO account_live_checkin_tokens (user_id, token_hash)
     VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET token_hash=EXCLUDED.token_hash, updated_at=NOW()`,
    [userId, hashToken(token)],
  );
  return { token };
}

export async function resolveLiveCheckinToken(token: string, database: Pick<PoolClient, "query"> = getDatabasePool()!, lock = false) {
  if (!validLiveCheckinTokenFormat(token)) return null;
  const result = await database.query<{ user_id: string }>(
    `SELECT live.user_id FROM account_live_checkin_tokens live
     JOIN auth_users users ON users.id=live.user_id
     WHERE live.token_hash=$1 AND users.banned=FALSE ${lock ? "FOR SHARE OF live" : ""}`,
    [hashToken(token)],
  );
  return result.rows[0]?.user_id ?? null;
}

export async function revokeLiveCheckinToken(userId: string) {
  await getDatabasePool()!.query("DELETE FROM account_live_checkin_tokens WHERE user_id=$1", [userId]);
}
