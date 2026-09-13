import "server-only";

import { getUserCheckinStats } from "@/lib/account-checkin-server";
import { AccountError, accountLifecycle, type AccountSession } from "@/lib/account-server";
import { buildResidentStatusState, isResidentStatusUnlocked } from "@/lib/account-resident-status";

export async function saveSelectedResidentStatus(session: AccountSession, selectedStatusId: string | null) {
  return accountLifecycle(session, async (client) => {
    const { totalDays } = await getUserCheckinStats(session.user.id, new Date(), client);
    if (selectedStatusId !== null && !isResidentStatusUnlocked(selectedStatusId, totalDays)) {
      throw new AccountError("该居民身份尚未解锁或不存在。", 400);
    }
    const updated = await client.query(
      `UPDATE auth_users SET selected_resident_status_id=$1, "updatedAt"=NOW()
       WHERE id=$2 RETURNING id`,
      [selectedStatusId, session.user.id],
    );
    if (!updated.rowCount) throw new AccountError("账号不存在。", 404);
    return buildResidentStatusState(totalDays, selectedStatusId);
  });
}
