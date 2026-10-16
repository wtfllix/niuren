import "server-only";
import { getDatabasePool } from "@/lib/database";
import { companionSafeInteger } from "@/lib/companion/accounting";

export async function unreadPointNotifications(userId: string) {
  const result = await getDatabasePool()!.query<{ id: string; amount: string }>(
    `SELECT id,amount FROM point_reward_notifications WHERE user_id=$1 AND read_at IS NULL
     ORDER BY created_at,id LIMIT 20`, [userId],
  );
  return result.rows.map(row => ({ id: row.id, amount: companionSafeInteger(row.amount) }));
}

export async function acknowledgePointNotification(userId: string, id: string) {
  // Scoped to the authenticated user. Repeated acknowledgement is a normal no-op.
  await getDatabasePool()!.query(
    "UPDATE point_reward_notifications SET read_at=clock_timestamp() WHERE user_id=$1 AND id=$2 AND read_at IS NULL", [userId, id],
  );
}
