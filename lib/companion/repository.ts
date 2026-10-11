import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { DatabaseRepository } from "@/lib/database-locks";
import { lockInteractionWrite } from "@/lib/interaction-guard";
import { AccountError, type AccountSession } from "@/lib/account-server";
import { getShanghaiDateString } from "@/lib/account-checkin-time";
import type { DanmuRoomLiveStatus } from "@/lib/danmu/types";
import { companionAuthorityStatus } from "./live-status";
import { companionSafeInteger, eligibleCompanionSeconds, splitCompanionInterval } from "./accounting";
import { COMPANION_MAX_GAP_SECONDS, COMPANION_POINT_RULE_VERSION, COMPANION_ROOM_ID, CompanionError, type CompanionLiveStatus, type CompanionStats } from "./config";

type StatsRow = {
  presence_cursor_at: Date | null;
  presence_status: CompanionLiveStatus | null;
  point_remainder_seconds: number;
};
type SessionRow = {
  id: string;
  last_heartbeat_seq: string;
  ended_at: Date | null;
};

// The optional database clock is a server/test dependency, never request input.
export class CompanionRepository extends DatabaseRepository {
  constructor(pool: Pool, private readonly clock?: (client: PoolClient) => Promise<Date>) { super(pool, "companion"); }

  private async now(client: PoolClient) {
    if (this.clock) return this.clock(client);
    return (await client.query<{ now: Date }>("SELECT clock_timestamp() AS now")).rows[0].now;
  }

  private async assertAccount(client: PoolClient, session: AccountSession) {
    const valid = await client.query(
      `SELECT 1 FROM auth_users account JOIN auth_sessions session ON session."userId"=account.id
       WHERE account.id=$1 AND session.id=$2 AND NOT account.banned AND session."expiresAt">clock_timestamp()`,
      [session.user.id, session.session.id],
    );
    if (!valid.rowCount) throw new AccountError("登录已失效，请重新登录。", 401);
  }

  private async write<T>(session: AccountSession, work: (client: PoolClient) => Promise<T>) {
    return this.transaction(async (client) => {
      // Shared lifecycle protection: different users can proceed concurrently.
      await lockInteractionWrite(client);
      await this.assertAccount(client, session);
      return work(client);
    });
  }

  private async lockStats(client: PoolClient, userId: string): Promise<StatsRow> {
    await client.query("INSERT INTO user_companion_stats(user_id) VALUES($1) ON CONFLICT DO NOTHING", [userId]);
    return (await client.query<StatsRow>("SELECT presence_cursor_at,presence_status,point_remainder_seconds FROM user_companion_stats WHERE user_id=$1 FOR UPDATE", [userId])).rows[0];
  }

  private async lockSession(client: PoolClient, userId: string, id: string) {
    const result = await client.query<SessionRow>(
      "SELECT id,last_heartbeat_seq,ended_at FROM companion_sessions WHERE id=$1 AND user_id=$2 AND room_id=$3 FOR UPDATE",
      [id, userId, COMPANION_ROOM_ID],
    );
    if (!result.rowCount) throw new CompanionError("陪伴会话不存在。", 404, "COMPANION_SESSION_NOT_FOUND");
    return result.rows[0];
  }

  private async stats(client: PoolClient, userId: string, now: Date): Promise<CompanionStats> {
    const result = await client.query<{
      today_seconds: string; total_seconds: string; today_points: string; lifetime_points: string; available_points: string;
    }>(
      `SELECT COALESCE(d.companion_seconds,0)::text AS today_seconds,
         COALESCE(s.total_companion_seconds,0)::text AS total_seconds,
         COALESCE(d.earned_points,0)::text AS today_points,
         COALESCE(s.lifetime_earned_points,0)::text AS lifetime_points,
         COALESCE(s.available_points,0)::text AS available_points
       FROM (VALUES ($1::text)) AS requested(user_id)
       LEFT JOIN user_companion_stats s ON s.user_id=requested.user_id
       LEFT JOIN user_companion_daily d ON d.user_id=requested.user_id AND d.companion_date=$2::date`,
      [userId, getShanghaiDateString(now)],
    );
    const row = result.rows[0];
    return {
      todayCompanionSeconds: companionSafeInteger(row.today_seconds), totalCompanionSeconds: companionSafeInteger(row.total_seconds),
      todayEarnedPoints: companionSafeInteger(row.today_points), lifetimeEarnedPoints: companionSafeInteger(row.lifetime_points),
      availablePoints: companionSafeInteger(row.available_points),
    };
  }

  async readStats(userId: string) {
    const client = await this.pool.connect();
    try { return await this.stats(client, userId, await this.now(client)); }
    finally { client.release(); }
  }

  async createSession(session: AccountSession, creationKey: string, authority: DanmuRoomLiveStatus | null) {
    return this.write(session, async (client) => {
      const userId = session.user.id;
      const stats = await this.lockStats(client, userId);
      await this.assertAccount(client, session);
      const now = await this.now(client);
      const status = companionAuthorityStatus(authority, now);
      const inserted = await client.query<SessionRow>(
        `INSERT INTO companion_sessions(id,user_id,room_id,creation_key,created_at,updated_at)
         VALUES($1,$2,$3,$4,$5,$5) ON CONFLICT (user_id,creation_key) DO NOTHING
         RETURNING id,last_heartbeat_seq,ended_at`, [randomUUID(), userId, COMPANION_ROOM_ID, creationKey, now],
      );
      const companion = inserted.rows[0] ?? (await client.query<SessionRow>(
        "SELECT id,last_heartbeat_seq,ended_at FROM companion_sessions WHERE user_id=$1 AND creation_key=$2", [userId, creationKey],
      )).rows[0];
      // Retried creates never restart an ended session or advance the shared cursor.
      // New windows keep a recent same-status baseline, preserving its pending time.
      if (inserted.rowCount && (!stats.presence_cursor_at
        || now.getTime() - stats.presence_cursor_at.getTime() > COMPANION_MAX_GAP_SECONDS * 1000
        || now < stats.presence_cursor_at || stats.presence_status !== status)) {
        await client.query("UPDATE user_companion_stats SET presence_cursor_at=$2,presence_status=$3,updated_at=$2 WHERE user_id=$1", [userId, now, status]);
      }
      return {
        sessionId: companion.id, ackSeq: companionSafeInteger(companion.last_heartbeat_seq),
        endedAt: companion.ended_at?.toISOString() ?? null, liveStatus: status,
        companionActive: !companion.ended_at && status === "live", stats: await this.stats(client, userId, now),
      };
    });
  }

  async heartbeat(session: AccountSession, id: string, seq: number, authority: DanmuRoomLiveStatus | null) {
    return this.write(session, async (client) => {
      const userId = session.user.id;
      const stats = await this.lockStats(client, userId);
      const companion = await this.lockSession(client, userId, id);
      await this.assertAccount(client, session);
      if (companion.ended_at) throw new CompanionError("陪伴会话已结束。", 409, "COMPANION_SESSION_ENDED");
      const ackSeq = companionSafeInteger(companion.last_heartbeat_seq);
      if (seq < ackSeq || seq > ackSeq + 1) {
        throw new CompanionError("心跳序号不连续，请同步后重试。", 409, "COMPANION_SEQ_CONFLICT", ackSeq);
      }
      const now = await this.now(client);
      const status = companionAuthorityStatus(authority, now);
      if (seq === ackSeq) {
        return { sessionId: id, ackSeq, liveStatus: status, companionActive: status === "live",
          creditedSeconds: 0, earnedPoints: 0, stats: await this.stats(client, userId, now) };
      }
      const creditedSeconds = eligibleCompanionSeconds(stats.presence_cursor_at, stats.presence_status, status, now);
      const split = splitCompanionInterval(stats.presence_cursor_at ?? now, creditedSeconds, stats.point_remainder_seconds);
      const updated = await client.query<{ available_points: string }>(
        `UPDATE user_companion_stats SET total_companion_seconds=total_companion_seconds+$2,
         point_remainder_seconds=$3,lifetime_earned_points=lifetime_earned_points+$4,available_points=available_points+$4,
         presence_cursor_at=$5,presence_status=$6,updated_at=$5 WHERE user_id=$1 RETURNING available_points`,
        [userId, creditedSeconds, split.remainder, split.earnedPoints, now, status],
      );
      for (const day of split.daily) {
        await client.query(
          `INSERT INTO user_companion_daily(user_id,companion_date,companion_seconds,earned_points,created_at,updated_at)
           VALUES($1,$2::date,$3,$4,$5,$5) ON CONFLICT (user_id,companion_date) DO UPDATE SET
           companion_seconds=user_companion_daily.companion_seconds+EXCLUDED.companion_seconds,
           earned_points=user_companion_daily.earned_points+EXCLUDED.earned_points,updated_at=EXCLUDED.updated_at`,
          [userId, day.date, day.seconds, day.points, now],
        );
      }
      await client.query("UPDATE companion_sessions SET last_heartbeat_at=$2,last_heartbeat_seq=$3,updated_at=$2 WHERE id=$1", [id, now, seq]);
      if (split.earnedPoints > 0) {
        await client.query(
          `INSERT INTO companion_points_ledger(user_id,amount,type,source,reference_id,rule_version,balance_after,created_at)
           VALUES($1,$2,'earn','companion',$3,$4,$5,$6)`,
          [userId, split.earnedPoints, `${id}:heartbeat:${seq}`, COMPANION_POINT_RULE_VERSION, updated.rows[0].available_points, now],
        );
      }
      return { sessionId: id, ackSeq: seq, liveStatus: status, companionActive: status === "live",
        creditedSeconds, earnedPoints: split.earnedPoints, stats: await this.stats(client, userId, now) };
    });
  }

  async endSession(session: AccountSession, id: string) {
    return this.write(session, async (client) => {
      // Same stats -> session lock order as heartbeat, but ending never creates stats.
      await client.query("SELECT user_id FROM user_companion_stats WHERE user_id=$1 FOR UPDATE", [session.user.id]);
      const companion = await this.lockSession(client, session.user.id, id);
      await this.assertAccount(client, session);
      const endedAt = companion.ended_at ?? await this.now(client);
      if (!companion.ended_at) await client.query("UPDATE companion_sessions SET ended_at=$2,updated_at=$2 WHERE id=$1", [id, endedAt]);
      return { sessionId: id, endedAt: endedAt.toISOString() };
    });
  }
}
