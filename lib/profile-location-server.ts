import "server-only";
import type { PoolClient } from "pg";
import { getDatabasePool } from "@/lib/database";
import { AccountError, accountLifecycle, type AccountSession } from "@/lib/account-server";
import { MIN_PUBLIC_CITY_COUNT, validateLocation, type MapLocationStats, type UserLocation } from "@/lib/profile-location";

export async function getMyLocation(userId: string): Promise<UserLocation> {
  const pool = getDatabasePool();
  if (!pool) throw new AccountError("位置服务暂时不可用。", 503);
  const result = await pool.query<UserLocation>(
    'SELECT "locationProvince" AS province, "locationCity" AS city FROM auth_users WHERE id=$1 AND NOT banned', [userId],
  );
  if (!result.rowCount) throw new AccountError("账号不存在。", 404);
  return { province: result.rows[0].province, city: result.rows[0].city };
}

export async function saveMyLocation(session: AccountSession, body: unknown): Promise<UserLocation> {
  const location = validateLocation(body);
  if (!location) throw new AccountError("请选择有效的省份和对应城市。", 400);
  return accountLifecycle(session, async (client) => {
    await client.query(
      'UPDATE auth_users SET "locationProvince"=$1,"locationCity"=$2,"locationUpdatedAt"=NOW(),"updatedAt"=NOW() WHERE id=$3',
      [location.province, location.city, session.user.id],
    );
    return location;
  });
}

export async function getMapLocationStats(database?: Pick<PoolClient, "query">): Promise<MapLocationStats> {
  const pool = database ?? getDatabasePool();
  if (!pool) throw new AccountError("地区统计暂时不可用。", 503);
  // A single statement provides a consistent snapshot. No identity fields leave SQL.
  const result = await pool.query<{ province: string; city: string | null; count: number }>(
    `SELECT "locationProvince" AS province,"locationCity" AS city,COUNT(*)::integer AS count
     FROM auth_users WHERE "locationProvince" IS NOT NULL AND NOT banned
     GROUP BY "locationProvince","locationCity" ORDER BY count DESC,province,city`,
  );
  const provinceCounts = new Map<string, number>();
  const cityStats: MapLocationStats["cityStats"] = [];
  let overseasCount = 0;
  for (const row of result.rows) {
    if (!validateLocation({ province: row.province, city: row.city })) continue;
    if (row.province === "海外") { overseasCount += row.count; continue; }
    provinceCounts.set(row.province, (provinceCounts.get(row.province) ?? 0) + row.count);
    if (row.city && row.count >= MIN_PUBLIC_CITY_COUNT) cityStats.push({ province: row.province, city: row.city, count: row.count });
  }
  return {
    provinceStats: Array.from(provinceCounts, ([province, count]) => ({ province, count })).sort((a, b) => b.count - a.count || a.province.localeCompare(b.province, "zh-CN")),
    cityStats,
    overseasCount,
  };
}
