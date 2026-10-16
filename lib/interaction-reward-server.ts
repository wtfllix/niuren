import "server-only";
import type { PoolClient } from "pg";
import { AccountError } from "@/lib/account-server";
import { authEnabled } from "@/lib/auth-config";
import { companionSafeInteger } from "@/lib/companion/accounting";
import { INTERACTION_RULE_VERSION, NO_INTERACTION_REWARD, interactionRewardRule, type InteractionRewardSource } from "./interaction-rewards";

export type RewardWallet = { userId: string; availablePoints: number };

/** Caller owns BEGIN and the lifecycle shared lock. Must precede business locks. */
export async function lockRewardWallet(client: PoolClient, actor?: { userId: string; sessionId?: string }, identityHash?: string): Promise<RewardWallet | null> {
  if (!authEnabled() || !actor) return null;
  const valid = await client.query(
    `SELECT account.id FROM auth_users account
     JOIN interaction_identities identity ON identity.id=account."interactionHash"
       AND identity.user_id=account.id AND identity.kind='account'
     WHERE account.id=$1 AND NOT account.banned
       AND ($2::text IS NULL OR EXISTS (SELECT 1 FROM auth_sessions session
         WHERE session.id=$2 AND session."userId"=account.id AND session."expiresAt">clock_timestamp()))
       AND ($3::text IS NULL OR account."interactionHash"=$3)`,
    [actor.userId, actor.sessionId ?? null, identityHash ?? null],
  );
  if (!valid.rowCount) throw new AccountError("登录已失效，请重新登录。", 401);
  await client.query("INSERT INTO user_companion_stats(user_id) VALUES($1) ON CONFLICT DO NOTHING", [actor.userId]);
  const row = (await client.query<{ available_points: string }>(
    "SELECT available_points FROM user_companion_stats WHERE user_id=$1 FOR UPDATE", [actor.userId],
  )).rows[0];
  return { userId: actor.userId, availablePoints: companionSafeInteger(row.available_points) };
}

/** Append-only provenance: merging/deleting content cannot turn a guest into a logged-in submission. */
export async function recordRewardSubmission(client: PoolClient, source: "event_rating" | "event_comment" | "niuren_note", eventId: string | null, recordKey: string, identityHash: string, wallet: RewardWallet | null) {
  if (!authEnabled()) return null;
  const row = (await client.query<{ id: string }>(
    `INSERT INTO interaction_reward_submissions(source,event_id,record_key,identity_hash,actor_kind,user_id)
     VALUES($1,$2,CASE WHEN $1::text='event_rating' THEN ($3::text)::jsonb::text ELSE $3::text END,$4,CASE WHEN $5::text IS NOT NULL THEN 'account'
       WHEN EXISTS (SELECT 1 FROM interaction_identities WHERE id=$4 AND kind='anonymous') THEN 'anonymous'
       ELSE 'unverified' END,$5) RETURNING id::text`,
    [source, eventId, recordKey, identityHash, wallet?.userId ?? null],
  )).rows[0];
  return row.id;
}

/** Only INSERT RETURNING may cause an increment. The caller commits both together. */
export async function awardInteractionPoints(client: PoolClient, wallet: RewardWallet | null, source: InteractionRewardSource, target: string, metadata: Record<string, unknown> = {}) {
  if (!wallet) return { ...NO_INTERACTION_REWARD };
  const { amount, referenceId } = interactionRewardRule(source, target);
  const next = companionSafeInteger(wallet.availablePoints + amount);
  const inserted = await client.query<{ id: string }>(
    `INSERT INTO companion_points_ledger(user_id,amount,type,source,reference_id,rule_version,balance_after,metadata)
     VALUES($1,$2,'earn',$3,$4,$5,$6,$7::jsonb)
     ON CONFLICT (user_id,source,reference_id) DO NOTHING RETURNING id::text`,
    [wallet.userId, amount, source, referenceId, INTERACTION_RULE_VERSION, next,
      JSON.stringify({ ...metadata, issuance_mode: "realtime" })],
  );
  if (!inserted.rowCount) return { ...NO_INTERACTION_REWARD, availablePoints: wallet.availablePoints };
  const updated = await client.query<{ available_points: string; lifetime_earned_points: string }>(
    `UPDATE user_companion_stats SET available_points=available_points+$2,
     lifetime_earned_points=lifetime_earned_points+$2,updated_at=clock_timestamp()
     WHERE user_id=$1 RETURNING available_points,lifetime_earned_points`, [wallet.userId, amount],
  );
  if (updated.rowCount !== 1) throw new Error("Reward wallet missing");
  companionSafeInteger(updated.rows[0].lifetime_earned_points);
  wallet.availablePoints = companionSafeInteger(updated.rows[0].available_points);
  return { awardedPoints: amount, rewardId: inserted.rows[0].id, availablePoints: wallet.availablePoints };
}
