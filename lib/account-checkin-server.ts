import "server-only";
import type { PoolClient } from "pg";

import { grantUserHonor } from "@/lib/account-honor-server";
import type { AccountHonorId } from "@/lib/account-honors";
import { getDatabasePool } from "@/lib/database";
import { getShanghaiDateString } from "@/lib/account-checkin-time";

export type UserCheckinStats = {
  checkedInToday: boolean;
  totalDays: number;
  lastCheckinDate: string | null;
};

async function getStatsForDate(userId: string, today: string, database: Pick<PoolClient, "query"> = getDatabasePool()!): Promise<UserCheckinStats> {
  const result = await database.query<{
    checked_in_today: boolean;
    total_days: number;
    last_checkin_date: string | null;
  }>(
    `SELECT COUNT(*)::integer AS total_days,
            MAX(checkin_date)::text AS last_checkin_date,
            COALESCE(BOOL_OR(checkin_date=$2::date), FALSE) AS checked_in_today
     FROM user_checkins WHERE user_id=$1`,
    [userId, today],
  );
  const row = result.rows[0];
  return { checkedInToday: row.checked_in_today, totalDays: row.total_days, lastCheckinDate: row.last_checkin_date };
}

export function getUserCheckinStats(userId: string, now: Date = new Date(), database?: Pick<PoolClient, "query">): Promise<UserCheckinStats> {
  return getStatsForDate(userId, getShanghaiDateString(now), database);
}

const checkinMilestones = [
  { days: 7, honorId: "checkin_7" },
  { days: 30, honorId: "checkin_30" },
  { days: 100, honorId: "checkin_100" },
  { days: 365, honorId: "checkin_365" },
] as const satisfies readonly { days: number; honorId: AccountHonorId }[];

export function evaluateCheckinHonors(totalDays: number): AccountHonorId[] {
  return checkinMilestones.filter(({ days }) => totalDays >= days).map(({ honorId }) => honorId);
}

export async function checkInUser(userId: string, options: Date | { now?: Date; source?: "manual" | "live" } = {}) {
  const now = options instanceof Date ? options : options.now ?? new Date();
  const source = options instanceof Date ? "manual" : options.source ?? "manual";
  const today = getShanghaiDateString(now);
  const client = await getDatabasePool()!.connect();
  try {
    await client.query("BEGIN");
    const inserted = await client.query(
      `INSERT INTO user_checkins (user_id, checkin_date, source)
       VALUES ($1, $2::date, $3)
       ON CONFLICT (user_id, checkin_date) DO NOTHING
       RETURNING id`,
      [userId, today, source],
    );
    const newlyCheckedIn = Boolean(inserted.rowCount);
    const checkin = await getStatsForDate(userId, today, client);
    const newHonors: AccountHonorId[] = [];
    if (newlyCheckedIn) {
      for (const honorId of evaluateCheckinHonors(checkin.totalDays)) {
        const granted = await grantUserHonor({
          userId,
          honorId,
          source: "account_checkin",
          metadata: { totalDays: checkin.totalDays },
          database: client,
        });
        if (granted.granted) newHonors.push(honorId);
      }
    }
    await client.query("COMMIT");
    return { newlyCheckedIn, checkin, newHonors };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
