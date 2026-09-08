import "server-only";
import type { PoolClient } from "pg";
import { authEnabled } from "@/lib/auth-config";

// Lifecycle operations take the exclusive form before touching any business rows.
// Ordinary writes take the shared form before their existing per-target locks.
export async function lockInteractionWrite(client: PoolClient, deviceHash?: string) {
  if (!authEnabled()) return;
  await client.query("SELECT pg_advisory_xact_lock_shared(731126, 11)");
  if (!deviceHash) return;
  const result = await client.query<{ kind: string; banned: boolean | null; user_id: string | null }>(
    `SELECT identity.kind, identity.user_id, account.banned
     FROM interaction_identities identity LEFT JOIN auth_users account ON account.id = identity.user_id
     WHERE identity.id = $1`, [deviceHash],
  );
  const identity = result.rows[0];
  if (identity?.kind === "retired" || (identity?.kind === "account" && (!identity.user_id || identity.banned))) {
    throw new Error("Interaction identity no longer writable");
  }
}
