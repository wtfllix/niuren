import "server-only";
import type { PoolClient } from "pg";
import { getDatabasePool } from "@/lib/database";
import { getShanghaiDateString } from "@/lib/account-checkin-time";
import { COMPANION_MAX_GAP_SECONDS } from "@/lib/companion/config";
import { companionAuthorityStatus, getCompanionLiveAuthority } from "@/lib/companion/live-status";
import { safeCatalog, companionById } from "@/lib/companions/catalog";
import { getDanmuCounts } from "@/lib/danmu/client";
import { getMapLocationStats } from "@/lib/profile-location-server";
import { runtimeConfigurationErrors } from "@/lib/runtime-config";
import { analyticsDateRange, fillSeries, shanghaiToday, type AnalyticsRangeKey } from "./time";
import type {
  AnalyticsSeriesPoint,
  CompanionAuthorityView,
  CompanionCurrent,
  CompanionSection,
  CompanionSeries,
  CompanionToday,
} from "./types";

const SHANGHAI_TOURNAMENT_ID = "champions-shanghai-2026";
const COMPANION_ISSUED_WINDOW_SECONDS = 120;
const QUERY_TIMEOUT_MS = 5_000;

export class AnalyticsUnavailableError extends Error {}

type Row = Record<string, unknown>;

async function one<T extends Row>(client: PoolClient, sql: string, params: unknown[] = []) {
  const result = await client.query<T>(sql, params);
  return result.rows[0];
}

async function many<T extends Row>(client: PoolClient, sql: string, params: unknown[] = []) {
  return (await client.query<T>(sql, params)).rows;
}

function int(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
}

function nullableInt(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  return int(value);
}

const DAY_WINDOW = (column: string, startParam: string, endParam: string) =>
  `${column} >= ((${startParam}::date)::timestamp AT TIME ZONE 'Asia/Shanghai')
   AND ${column} < (((${endParam}::date + 1)::timestamp) AT TIME ZONE 'Asia/Shanghai')`;

const SHANGHAI_DAY = (expression: string) => `((${expression} AT TIME ZONE 'Asia/Shanghai')::date)::text`;

/* -------------------------------------------------------------------------- */
/* Users                                                                      */
/* -------------------------------------------------------------------------- */

type UserSection = {
  total: number;
  today: number;
  yesterday: number;
  series: AnalyticsSeriesPoint[];
  logins: {
    todaySessions: number;
    todayUsers: number;
    rangeSessions: number;
    rangeUsers: number;
    series: AnalyticsSeriesPoint[];
  };
};

async function readUsers(client: PoolClient, today: string, start: string, end: string): Promise<UserSection> {
  const totals = await one<{ total: number; today: number; yesterday: number }>(
    client,
    `SELECT
       (SELECT COUNT(*)::int FROM auth_users) AS total,
       (SELECT COUNT(*)::int FROM auth_users WHERE ${DAY_WINDOW('"createdAt"', "$1", "$1")}) AS today,
       (SELECT COUNT(*)::int FROM auth_users WHERE ${DAY_WINDOW('"createdAt"', "($1::date - 1)::text", "($1::date - 1)::text")}) AS yesterday`,
    [today],
  );
  const seriesRows = await many<{ date: string; value: number }>(
    client,
    `SELECT ${SHANGHAI_DAY('"createdAt"')} AS date, COUNT(*)::int AS value
     FROM auth_users WHERE ${DAY_WINDOW('"createdAt"', "$1", "$2")}
     GROUP BY 1 ORDER BY 1`,
    [start, end],
  );
  const loginTotals = await one<{ today_sessions: number; today_users: number; range_sessions: number; range_users: number }>(
    client,
    `SELECT
       COUNT(*) FILTER (WHERE ${DAY_WINDOW('"createdAt"', "$1", "$1")})::int AS today_sessions,
       COUNT(DISTINCT "userId") FILTER (WHERE ${DAY_WINDOW('"createdAt"', "$1", "$1")})::int AS today_users,
       COUNT(*) FILTER (WHERE ${DAY_WINDOW('"createdAt"', "$2", "$3")})::int AS range_sessions,
       COUNT(DISTINCT "userId") FILTER (WHERE ${DAY_WINDOW('"createdAt"', "$2", "$3")})::int AS range_users
     FROM auth_sessions`,
    [today, start, end],
  );
  const loginSeries = await many<{ date: string; value: number }>(
    client,
    `SELECT ${SHANGHAI_DAY('"createdAt"')} AS date, COUNT(*)::int AS value
     FROM auth_sessions WHERE ${DAY_WINDOW('"createdAt"', "$1", "$2")}
     GROUP BY 1 ORDER BY 1`,
    [start, end],
  );
  return {
    total: int(totals?.total),
    today: int(totals?.today),
    yesterday: int(totals?.yesterday),
    series: seriesRows.map((row) => ({ date: row.date, value: int(row.value) })),
    logins: {
      todaySessions: int(loginTotals?.today_sessions),
      todayUsers: int(loginTotals?.today_users),
      rangeSessions: int(loginTotals?.range_sessions),
      rangeUsers: int(loginTotals?.range_users),
      series: loginSeries.map((row) => ({ date: row.date, value: int(row.value) })),
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Traffic                                                                    */
/* -------------------------------------------------------------------------- */

type TrafficSection = {
  totalDevices: number;
  counter: number | null;
  todayNew: number;
  rangeNew: number;
  series: AnalyticsSeriesPoint[];
};

async function readTraffic(client: PoolClient, today: string, start: string, end: string): Promise<TrafficSection> {
  const totals = await one<{ total: number; today: number; range: number }>(
    client,
    `SELECT
       COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE ${DAY_WINDOW("first_seen_at", "$1", "$1")})::int AS today,
       COUNT(*) FILTER (WHERE ${DAY_WINDOW("first_seen_at", "$2", "$3")})::int AS range
     FROM site_visitors`,
    [today, start, end],
  );
  const counterRow = await one<{ visitor_count: number }>(
    client,
    "SELECT visitor_count::int AS visitor_count FROM site_visitor_stats WHERE singleton_id=1",
  );
  const seriesRows = await many<{ date: string; value: number }>(
    client,
    `SELECT ${SHANGHAI_DAY("first_seen_at")} AS date, COUNT(*)::int AS value
     FROM site_visitors WHERE ${DAY_WINDOW("first_seen_at", "$1", "$2")}
     GROUP BY 1 ORDER BY 1`,
    [start, end],
  );
  return {
    totalDevices: int(totals?.total),
    counter: counterRow ? int(counterRow.visitor_count) : null,
    todayNew: int(totals?.today),
    rangeNew: int(totals?.range),
    series: seriesRows.map((row) => ({ date: row.date, value: int(row.value) })),
  };
}

/* -------------------------------------------------------------------------- */
/* Map                                                                        */
/* -------------------------------------------------------------------------- */

type MapSection = {
  locatedUsers: number;
  todayUpdated: number;
  rangeUpdated: number;
  series: AnalyticsSeriesPoint[];
  provinces: Array<{ province: string; count: number }>;
  cities: Array<{ province: string; city: string; count: number }>;
  overseas: number;
  unavailable: boolean;
};

async function readMap(client: PoolClient, today: string, start: string, end: string): Promise<MapSection> {
  const totals = await one<{ located: number; today: number; range: number }>(
    client,
    `SELECT
       COUNT(*) FILTER (WHERE "locationProvince" IS NOT NULL AND NOT banned)::int AS located,
       COUNT(*) FILTER (WHERE ${DAY_WINDOW('"locationUpdatedAt"', "$1", "$1")})::int AS today,
       COUNT(*) FILTER (WHERE ${DAY_WINDOW('"locationUpdatedAt"', "$2", "$3")})::int AS range
     FROM auth_users WHERE NOT banned`,
    [today, start, end],
  );
  const seriesRows = await many<{ date: string; value: number }>(
    client,
    `SELECT ${SHANGHAI_DAY('"locationUpdatedAt"')} AS date, COUNT(*)::int AS value
     FROM auth_users WHERE NOT banned AND ${DAY_WINDOW('"locationUpdatedAt"', "$1", "$2")}
     GROUP BY 1 ORDER BY 1`,
    [start, end],
  );
  // Optional distribution query: keep the main snapshot usable if this one
  // fails, but restore the transaction before issuing more statements.
  await client.query("SAVEPOINT analytics_map");
  try {
    const stats = await getMapLocationStats(client);
    await client.query("RELEASE SAVEPOINT analytics_map");
    return {
      locatedUsers: int(totals?.located),
      todayUpdated: int(totals?.today),
      rangeUpdated: int(totals?.range),
      series: seriesRows.map((row) => ({ date: row.date, value: int(row.value) })),
      provinces: stats.provinceStats,
      cities: stats.cityStats,
      overseas: stats.overseasCount,
      unavailable: false,
    };
  } catch {
    await client.query("ROLLBACK TO SAVEPOINT analytics_map");
    await client.query("RELEASE SAVEPOINT analytics_map");
    return {
      locatedUsers: int(totals?.located),
      todayUpdated: int(totals?.today),
      rangeUpdated: int(totals?.range),
      series: seriesRows.map((row) => ({ date: row.date, value: int(row.value) })),
      provinces: [],
      cities: [],
      overseas: 0,
      unavailable: true,
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Companion                                                                  */
/* -------------------------------------------------------------------------- */

function authorityView(authority: Awaited<ReturnType<typeof getCompanionLiveAuthority>>, now: Date): CompanionAuthorityView {
  const status = companionAuthorityStatus(authority, now);
  return {
    status,
    observedAt: authority?.observedAt ?? null,
    validUntil: authority?.validUntil ?? null,
    liveSessionId: status === "live" ? authority?.liveSessionId ?? null : null,
  };
}

async function readCompanionAuthority(now: Date) {
  try {
    return authorityView(await getCompanionLiveAuthority(), now);
  } catch {
    return { status: "unknown" as const, observedAt: null, validUntil: null, liveSessionId: null };
  }
}

async function readCompanionCurrent(
  client: PoolClient,
  authority: CompanionAuthorityView,
  catalog: Awaited<ReturnType<typeof safeCatalog>>,
): Promise<CompanionCurrent> {
  const active = await one<{ sessions: number; users: number }>(
    client,
    `SELECT COUNT(*)::int AS sessions, COUNT(DISTINCT user_id)::int AS users
     FROM companion_sessions
     WHERE ended_at IS NULL
       AND last_heartbeat_at > clock_timestamp() - make_interval(secs => $1)`,
    [COMPANION_MAX_GAP_SECONDS],
  );
  const liveSessionUsers = authority.liveSessionId
    ? int((await one<{ users: number }>(
      client,
      `SELECT COUNT(DISTINCT live.user_id)::int AS users
       FROM user_companion_live_sessions live
       JOIN companion_sessions session ON session.user_id=live.user_id
       WHERE live.live_session_id=$1::uuid
         AND live.updated_at > clock_timestamp() - make_interval(secs => $2)
         AND session.ended_at IS NULL
         AND session.last_heartbeat_at > clock_timestamp() - make_interval(secs => $2)`,
      [authority.liveSessionId, COMPANION_MAX_GAP_SECONDS],
    ))?.users)
    : null;

  let eligibleUsers: number | null = null;
  if (authority.status === "live") {
    eligibleUsers = int((await one<{ users: number }>(
      client,
      `WITH active AS (
         SELECT DISTINCT user_id FROM companion_sessions
         WHERE ended_at IS NULL
           AND last_heartbeat_at > clock_timestamp() - make_interval(secs => $2)
       )
       SELECT COUNT(*)::int AS users
       FROM user_companion_stats stats
       JOIN active ON active.user_id=stats.user_id
       WHERE stats.presence_status='live'
         AND stats.presence_cursor_at > clock_timestamp() - make_interval(secs => $2)
         AND ($1::uuid IS NULL OR stats.presence_live_session_id=$1::uuid)`,
      [authority.liveSessionId, COMPANION_MAX_GAP_SECONDS],
    ))?.users);
  } else if (authority.status === "offline") {
    eligibleUsers = 0;
  }

  const paused = await one<{ offline: number; unknown: number }>(
    client,
    `WITH active AS (
       SELECT DISTINCT user_id FROM companion_sessions
       WHERE ended_at IS NULL
         AND last_heartbeat_at > clock_timestamp() - make_interval(secs => $1)
     )
     SELECT
       COUNT(*) FILTER (WHERE stats.presence_status='offline')::int AS offline,
       COUNT(*) FILTER (WHERE stats.presence_status='unknown')::int AS unknown
     FROM user_companion_stats stats
     JOIN active ON active.user_id=stats.user_id
     WHERE stats.presence_cursor_at > clock_timestamp() - make_interval(secs => $1)`,
    [COMPANION_MAX_GAP_SECONDS],
  );

  let pausedUsers = int(paused?.offline);
  let unknownUsers = int(paused?.unknown);
  if (authority.status === "offline") {
    pausedUsers = int(active?.users);
    unknownUsers = 0;
  } else if (authority.status === "unknown") {
    pausedUsers = 0;
    unknownUsers = int(active?.users);
  }

  const issued = await one<{ users: number; points: number; entries: number }>(
    client,
    `SELECT COUNT(DISTINCT user_id)::int AS users,
            COALESCE(SUM(amount),0)::int AS points,
            COUNT(*)::int AS entries
     FROM companion_points_ledger
     WHERE type='earn' AND source='companion'
       AND created_at > clock_timestamp() - make_interval(secs => $1)`,
    [COMPANION_ISSUED_WINDOW_SECONDS],
  );

  const themeRows = await many<{ id: string; users: number }>(
    client,
    `SELECT stats.selected_companion_id AS id, COUNT(DISTINCT stats.user_id)::int AS users
     FROM user_companion_stats stats
     JOIN companion_sessions session ON session.user_id=stats.user_id
     WHERE session.ended_at IS NULL
       AND session.last_heartbeat_at > clock_timestamp() - make_interval(secs => $1)
     GROUP BY 1 ORDER BY users DESC, id`,
    [COMPANION_MAX_GAP_SECONDS],
  );
  const themes = themeRows.map((row) => ({
    id: row.id,
    name: companionById(catalog, row.id)?.name ?? row.id,
    users: int(row.users),
  }));

  return {
    activeUsers: int(active?.users),
    activeSessions: int(active?.sessions),
    liveSessionUsers,
    eligibleUsers,
    pausedUsers,
    unknownUsers,
    issuedUsers: int(issued?.users),
    issuedPoints: int(issued?.points),
    issuedWindowSeconds: COMPANION_ISSUED_WINDOW_SECONDS,
    themes,
  };
}

async function readCompanionToday(
  client: PoolClient,
  today: string,
  start: string,
  end: string,
  dates: string[],
): Promise<{ today: CompanionToday; range: CompanionSection["range"]; series: CompanionSeries }> {
  const dailyToday = await one<{ users: number; seconds: number; points: number }>(
    client,
    `SELECT COUNT(*) FILTER (WHERE companion_seconds > 0)::int AS users,
            COALESCE(SUM(companion_seconds),0)::int AS seconds,
            COALESCE(SUM(earned_points),0)::int AS points
     FROM user_companion_daily WHERE companion_date=$1::date`,
    [today],
  );
  const sessionsToday = await one<{ sessions: number; users: number }>(
    client,
    `SELECT COUNT(*)::int AS sessions, COUNT(DISTINCT user_id)::int AS users
     FROM companion_sessions WHERE ${DAY_WINDOW("created_at", "$1", "$1")}`,
    [today],
  );
  const issuedToday = await one<{ points: number }>(
    client,
    `SELECT COALESCE(SUM(amount),0)::int AS points
     FROM companion_points_ledger
     WHERE type='earn' AND source='companion' AND ${DAY_WINDOW("created_at", "$1", "$1")}`,
    [today],
  );
  const rangeDaily = await one<{ users: number; seconds: number; points: number }>(
    client,
    `SELECT COUNT(DISTINCT user_id) FILTER (WHERE companion_seconds > 0)::int AS users,
            COALESCE(SUM(companion_seconds),0)::int AS seconds,
            COALESCE(SUM(earned_points),0)::int AS points
     FROM user_companion_daily WHERE companion_date BETWEEN $1::date AND $2::date`,
    [start, end],
  );
  const rangeSessions = await one<{ sessions: number; users: number }>(
    client,
    `SELECT COUNT(*)::int AS sessions, COUNT(DISTINCT user_id)::int AS users
     FROM companion_sessions WHERE ${DAY_WINDOW("created_at", "$1", "$2")}`,
    [start, end],
  );
  const rangeIssued = await one<{ points: number }>(
    client,
    `SELECT COALESCE(SUM(amount),0)::int AS points
     FROM companion_points_ledger
     WHERE type='earn' AND source='companion' AND ${DAY_WINDOW("created_at", "$1", "$2")}`,
    [start, end],
  );
  const dailySeries = await many<{ date: string; users: number; seconds: number; points: number }>(
    client,
    `SELECT companion_date::text AS date,
            COUNT(*) FILTER (WHERE companion_seconds > 0)::int AS users,
            COALESCE(SUM(companion_seconds),0)::int AS seconds,
            COALESCE(SUM(earned_points),0)::int AS points
     FROM user_companion_daily WHERE companion_date BETWEEN $1::date AND $2::date
     GROUP BY 1 ORDER BY 1`,
    [start, end],
  );
  const sessionSeries = await many<{ date: string; value: number }>(
    client,
    `SELECT ${SHANGHAI_DAY("created_at")} AS date, COUNT(*)::int AS value
     FROM companion_sessions WHERE ${DAY_WINDOW("created_at", "$1", "$2")}
     GROUP BY 1 ORDER BY 1`,
    [start, end],
  );
  const issuedSeries = await many<{ date: string; value: number }>(
    client,
    `SELECT ${SHANGHAI_DAY("created_at")} AS date, COALESCE(SUM(amount),0)::int AS value
     FROM companion_points_ledger
     WHERE type='earn' AND source='companion' AND ${DAY_WINDOW("created_at", "$1", "$2")}
     GROUP BY 1 ORDER BY 1`,
    [start, end],
  );

  const users = int(dailyToday?.users);
  const seconds = int(dailyToday?.seconds);
  const points = int(dailyToday?.points);
  const rangeUsers = int(rangeDaily?.users);
  const rangeSeconds = int(rangeDaily?.seconds);
  const rangePoints = int(rangeDaily?.points);

  return {
    today: {
      activeUsers: users,
      openedUsers: int(sessionsToday?.users),
      sessions: int(sessionsToday?.sessions),
      seconds,
      points,
      issuedPoints: int(issuedToday?.points),
      averageSeconds: users > 0 ? Math.round(seconds / users) : null,
      // There is no per-day points cap in the current companion rules.
      capUsers: null,
    },
    range: {
      users: rangeUsers,
      sessions: int(rangeSessions?.sessions),
      seconds: rangeSeconds,
      points: rangePoints,
      issuedPoints: int(rangeIssued?.points),
      averageSeconds: rangeUsers > 0 ? Math.round(rangeSeconds / rangeUsers) : null,
    },
    series: {
      users: fillSeries(dailySeries, dates, (row) => int(row.users)),
      seconds: fillSeries(dailySeries, dates, (row) => int(row.seconds)),
      points: fillSeries(dailySeries, dates, (row) => int(row.points)),
      issuedPoints: fillSeries(issuedSeries, dates, (row) => int(row.value)),
      sessions: fillSeries(sessionSeries, dates, (row) => int(row.value)),
    },
  };
}

async function readCompanion(
  client: PoolClient,
  authority: CompanionAuthorityView,
  today: string,
  start: string,
  end: string,
  dates: string[],
): Promise<CompanionSection> {
  const catalog = await safeCatalog();
  const current = await readCompanionCurrent(client, authority, catalog);
  const daily = await readCompanionToday(client, today, start, end, dates);
  return { authority, current, today: daily.today, range: daily.range, series: daily.series, themes: current.themes };
}

/* -------------------------------------------------------------------------- */
/* Check-in                                                                   */
/* -------------------------------------------------------------------------- */

type CheckinSection = {
  todayUsers: number;
  todayActions: number;
  rangeUsers: number;
  rangeActions: number;
  liveActions: number;
  manualActions: number;
  series: { users: AnalyticsSeriesPoint[]; actions: AnalyticsSeriesPoint[] };
};

async function readCheckin(client: PoolClient, today: string, start: string, end: string, dates: string[]): Promise<CheckinSection> {
  const totals = await one<{ today_users: number; today_actions: number; range_users: number; range_actions: number; live_actions: number; manual_actions: number }>(
    client,
    `SELECT
       COUNT(DISTINCT user_id) FILTER (WHERE checkin_date=$1::date)::int AS today_users,
       COUNT(*) FILTER (WHERE checkin_date=$1::date)::int AS today_actions,
       COUNT(DISTINCT user_id) FILTER (WHERE checkin_date BETWEEN $2::date AND $3::date)::int AS range_users,
       COUNT(*) FILTER (WHERE checkin_date BETWEEN $2::date AND $3::date)::int AS range_actions,
       COUNT(*) FILTER (WHERE source='live')::int AS live_actions,
       COUNT(*) FILTER (WHERE source='manual')::int AS manual_actions
     FROM user_checkins
     WHERE checkin_date BETWEEN $2::date AND $3::date`,
    [today, start, end],
  );
  const rows = await many<{ date: string; users: number; actions: number }>(
    client,
    `SELECT checkin_date::text AS date, COUNT(DISTINCT user_id)::int AS users, COUNT(*)::int AS actions
     FROM user_checkins WHERE checkin_date BETWEEN $1::date AND $2::date
     GROUP BY 1 ORDER BY 1`,
    [start, end],
  );
  return {
    todayUsers: int(totals?.today_users),
    todayActions: int(totals?.today_actions),
    rangeUsers: int(totals?.range_users),
    rangeActions: int(totals?.range_actions),
    liveActions: int(totals?.live_actions),
    manualActions: int(totals?.manual_actions),
    series: {
      users: fillSeries(rows, dates, (row) => int(row.users)),
      actions: fillSeries(rows, dates, (row) => int(row.actions)),
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Event ratings                                                              */
/* -------------------------------------------------------------------------- */

type RatingSection = {
  todayUsers: number;
  todayActions: number;
  rangeUsers: number;
  rangeActions: number;
  accountUsers: number;
  anonymousUsers: number;
  submissions: number;
  series: { users: AnalyticsSeriesPoint[]; actions: AnalyticsSeriesPoint[] };
};

async function readRatings(client: PoolClient, today: string, start: string, end: string, dates: string[]): Promise<RatingSection> {
  const totals = await one<{
    today_users: number; today_actions: number; range_users: number; range_actions: number;
    account_users: number; anonymous_users: number;
  }>(
    client,
    `SELECT
       COUNT(DISTINCT r.device_id_hash) FILTER (WHERE ${DAY_WINDOW("r.updated_at", "$1", "$1")})::int AS today_users,
       COUNT(*) FILTER (WHERE ${DAY_WINDOW("r.updated_at", "$1", "$1")})::int AS today_actions,
       COUNT(DISTINCT r.device_id_hash) FILTER (WHERE ${DAY_WINDOW("r.updated_at", "$2", "$3")})::int AS range_users,
       COUNT(*) FILTER (WHERE ${DAY_WINDOW("r.updated_at", "$2", "$3")})::int AS range_actions,
       COUNT(DISTINCT r.device_id_hash) FILTER (WHERE ${DAY_WINDOW("r.updated_at", "$2", "$3")} AND i.kind='account')::int AS account_users,
       COUNT(DISTINCT r.device_id_hash) FILTER (WHERE ${DAY_WINDOW("r.updated_at", "$2", "$3")} AND COALESCE(i.kind,'anonymous')<>'account')::int AS anonymous_users
     FROM event_ratings r
     LEFT JOIN interaction_identities i ON i.id=r.device_id_hash`,
    [today, start, end],
  );
  const submission = await one<{ value: number }>(
    client,
    `SELECT COUNT(*)::int AS value FROM interaction_reward_submissions
     WHERE source='event_rating' AND ${DAY_WINDOW("submitted_at", "$1", "$2")}`,
    [start, end],
  );
  const rows = await many<{ date: string; users: number; actions: number }>(
    client,
    `SELECT ${SHANGHAI_DAY("updated_at")} AS date,
            COUNT(DISTINCT device_id_hash)::int AS users,
            COUNT(*)::int AS actions
     FROM event_ratings WHERE ${DAY_WINDOW("updated_at", "$1", "$2")}
     GROUP BY 1 ORDER BY 1`,
    [start, end],
  );
  return {
    todayUsers: int(totals?.today_users),
    todayActions: int(totals?.today_actions),
    rangeUsers: int(totals?.range_users),
    rangeActions: int(totals?.range_actions),
    accountUsers: int(totals?.account_users),
    anonymousUsers: int(totals?.anonymous_users),
    submissions: int(submission?.value),
    series: {
      users: fillSeries(rows, dates, (row) => int(row.users)),
      actions: fillSeries(rows, dates, (row) => int(row.actions)),
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Event comments                                                             */
/* -------------------------------------------------------------------------- */

type CommentSection = {
  todayUsers: number;
  todayActions: number;
  rangeUsers: number;
  rangeActions: number;
  accountUsers: number;
  anonymousUsers: number;
  approved: number;
  pending: number;
  series: { users: AnalyticsSeriesPoint[]; actions: AnalyticsSeriesPoint[] };
};

async function readComments(client: PoolClient, today: string, start: string, end: string, dates: string[]): Promise<CommentSection> {
  const totals = await one<{
    today_users: number; today_actions: number; range_users: number; range_actions: number;
    account_users: number; anonymous_users: number; approved: number; pending: number;
  }>(
    client,
    `SELECT
       COUNT(DISTINCT c.device_id_hash) FILTER (WHERE ${DAY_WINDOW("c.created_at", "$1", "$1")})::int AS today_users,
       COUNT(*) FILTER (WHERE ${DAY_WINDOW("c.created_at", "$1", "$1")})::int AS today_actions,
       COUNT(DISTINCT c.device_id_hash) FILTER (WHERE ${DAY_WINDOW("c.created_at", "$2", "$3")})::int AS range_users,
       COUNT(*) FILTER (WHERE ${DAY_WINDOW("c.created_at", "$2", "$3")})::int AS range_actions,
       COUNT(DISTINCT c.device_id_hash) FILTER (WHERE ${DAY_WINDOW("c.created_at", "$2", "$3")} AND i.kind='account')::int AS account_users,
       COUNT(DISTINCT c.device_id_hash) FILTER (WHERE ${DAY_WINDOW("c.created_at", "$2", "$3")} AND COALESCE(i.kind,'anonymous')<>'account')::int AS anonymous_users,
       COUNT(*) FILTER (WHERE ${DAY_WINDOW("c.created_at", "$2", "$3")} AND c.status='approved')::int AS approved,
       COUNT(*) FILTER (WHERE ${DAY_WINDOW("c.created_at", "$2", "$3")} AND c.status='pending')::int AS pending
     FROM event_comments c
     LEFT JOIN interaction_identities i ON i.id=c.device_id_hash`,
    [today, start, end],
  );
  const rows = await many<{ date: string; users: number; actions: number }>(
    client,
    `SELECT ${SHANGHAI_DAY("created_at")} AS date,
            COUNT(DISTINCT device_id_hash)::int AS users,
            COUNT(*)::int AS actions
     FROM event_comments WHERE ${DAY_WINDOW("created_at", "$1", "$2")}
     GROUP BY 1 ORDER BY 1`,
    [start, end],
  );
  return {
    todayUsers: int(totals?.today_users),
    todayActions: int(totals?.today_actions),
    rangeUsers: int(totals?.range_users),
    rangeActions: int(totals?.range_actions),
    accountUsers: int(totals?.account_users),
    anonymousUsers: int(totals?.anonymous_users),
    approved: int(totals?.approved),
    pending: int(totals?.pending),
    series: {
      users: fillSeries(rows, dates, (row) => int(row.users)),
      actions: fillSeries(rows, dates, (row) => int(row.actions)),
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Notes                                                                      */
/* -------------------------------------------------------------------------- */

type NoteSection = {
  todayUsers: number;
  todayNotes: number;
  todayLikes: number;
  rangeUsers: number;
  rangeNotes: number;
  rangeLikes: number;
  accountUsers: number;
  anonymousUsers: number;
  approved: number;
  series: { notes: AnalyticsSeriesPoint[]; likes: AnalyticsSeriesPoint[] };
};

async function readNotes(client: PoolClient, today: string, start: string, end: string, dates: string[]): Promise<NoteSection> {
  const totals = await one<{
    today_users: number; today_notes: number; today_likes: number;
    range_users: number; range_notes: number; range_likes: number;
    account_users: number; anonymous_users: number; approved: number;
  }>(
    client,
    `SELECT
       COUNT(DISTINCT n.device_id_hash) FILTER (WHERE ${DAY_WINDOW("n.created_at", "$1", "$1")})::int AS today_users,
       COUNT(*) FILTER (WHERE ${DAY_WINDOW("n.created_at", "$1", "$1")})::int AS today_notes,
       (SELECT COUNT(*)::int FROM niuren_note_likes l WHERE ${DAY_WINDOW("l.created_at", "$1", "$1")}) AS today_likes,
       COUNT(DISTINCT n.device_id_hash) FILTER (WHERE ${DAY_WINDOW("n.created_at", "$2", "$3")})::int AS range_users,
       COUNT(*) FILTER (WHERE ${DAY_WINDOW("n.created_at", "$2", "$3")})::int AS range_notes,
       (SELECT COUNT(*)::int FROM niuren_note_likes l WHERE ${DAY_WINDOW("l.created_at", "$2", "$3")}) AS range_likes,
       COUNT(DISTINCT n.device_id_hash) FILTER (WHERE ${DAY_WINDOW("n.created_at", "$2", "$3")} AND i.kind='account')::int AS account_users,
       COUNT(DISTINCT n.device_id_hash) FILTER (WHERE ${DAY_WINDOW("n.created_at", "$2", "$3")} AND COALESCE(i.kind,'anonymous')<>'account')::int AS anonymous_users,
       COUNT(*) FILTER (WHERE ${DAY_WINDOW("n.created_at", "$2", "$3")} AND n.status='approved')::int AS approved
     FROM niuren_notes n
     LEFT JOIN interaction_identities i ON i.id=n.device_id_hash`,
    [today, start, end],
  );
  const noteRows = await many<{ date: string; value: number }>(
    client,
    `SELECT ${SHANGHAI_DAY("created_at")} AS date, COUNT(*)::int AS value
     FROM niuren_notes WHERE ${DAY_WINDOW("created_at", "$1", "$2")}
     GROUP BY 1 ORDER BY 1`,
    [start, end],
  );
  const likeRows = await many<{ date: string; value: number }>(
    client,
    `SELECT ${SHANGHAI_DAY("created_at")} AS date, COUNT(*)::int AS value
     FROM niuren_note_likes WHERE ${DAY_WINDOW("created_at", "$1", "$2")}
     GROUP BY 1 ORDER BY 1`,
    [start, end],
  );
  return {
    todayUsers: int(totals?.today_users),
    todayNotes: int(totals?.today_notes),
    todayLikes: int(totals?.today_likes),
    rangeUsers: int(totals?.range_users),
    rangeNotes: int(totals?.range_notes),
    rangeLikes: int(totals?.range_likes),
    accountUsers: int(totals?.account_users),
    anonymousUsers: int(totals?.anonymous_users),
    approved: int(totals?.approved),
    series: {
      notes: fillSeries(noteRows, dates, (row) => int(row.value)),
      likes: fillSeries(likeRows, dates, (row) => int(row.value)),
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Predictions                                                                */
/* -------------------------------------------------------------------------- */

type PredictionSection = {
  participants: number;
  savedPredictions: number;
  todayUsers: number;
  todayActions: number;
  rangeUsers: number;
  rangeActions: number;
  scoredUsers: number;
  coinTiers: Array<{ tier: string; users: number }>;
  staleScores: number | null;
  groupRows: number;
  knockoutRows: number;
  playoffRows: number;
  series: AnalyticsSeriesPoint[];
};

async function readPredictions(client: PoolClient, today: string, start: string, end: string, dates: string[]): Promise<PredictionSection> {
  const union = `SELECT user_id, created_at, updated_at FROM group_predictions WHERE tournament_id=$1
                 UNION ALL
                 SELECT user_id, created_at, updated_at FROM knockout_predictions WHERE tournament_id=$1
                 UNION ALL
                 SELECT user_id, created_at, updated_at FROM playoff_match_predictions WHERE tournament_id=$1`;
  const totals = await one<{
    participants: number; rows: number; today_users: number; today_actions: number;
    range_users: number; range_actions: number;
  }>(
    client,
    `WITH activity AS (${union})
     SELECT COUNT(DISTINCT user_id)::int AS participants,
            COUNT(*)::int AS rows,
            COUNT(DISTINCT user_id) FILTER (WHERE ${DAY_WINDOW("updated_at", "$2", "$2")})::int AS today_users,
            COUNT(*) FILTER (WHERE ${DAY_WINDOW("updated_at", "$2", "$2")})::int AS today_actions,
            COUNT(DISTINCT user_id) FILTER (WHERE ${DAY_WINDOW("updated_at", "$3", "$4")})::int AS range_users,
            COUNT(*) FILTER (WHERE ${DAY_WINDOW("updated_at", "$3", "$4")})::int AS range_actions
     FROM activity`,
    [SHANGHAI_TOURNAMENT_ID, today, start, end],
  );
  const tableCounts = await one<{ group_rows: number; knockout_rows: number; playoff_rows: number }>(
    client,
    `SELECT
       (SELECT COUNT(*)::int FROM group_predictions WHERE tournament_id=$1) AS group_rows,
       (SELECT COUNT(*)::int FROM knockout_predictions WHERE tournament_id=$1) AS knockout_rows,
       (SELECT COUNT(*)::int FROM playoff_match_predictions WHERE tournament_id=$1) AS playoff_rows`,
    [SHANGHAI_TOURNAMENT_ID],
  );
  const scored = await one<{ users: number }>(
    client,
    "SELECT COUNT(*)::int AS users FROM user_event_scores WHERE tournament_id=$1",
    [SHANGHAI_TOURNAMENT_ID],
  );
  const tiers = await many<{ tier: string; users: number }>(
    client,
    `SELECT coin_tier AS tier, COUNT(*)::int AS users
     FROM user_event_scores WHERE tournament_id=$1
     GROUP BY 1 ORDER BY users DESC, tier`,
    [SHANGHAI_TOURNAMENT_ID],
  );
  const stale = await one<{ users: number }>(
    client,
    `WITH latest AS (
       SELECT MAX(updated_at) AS at FROM playoff_match_results WHERE tournament_id=$1
     )
     SELECT COUNT(*)::int AS users
     FROM user_event_scores score, latest
     WHERE score.tournament_id=$1 AND latest.at IS NOT NULL
       AND score.last_calculated_at < latest.at`,
    [SHANGHAI_TOURNAMENT_ID],
  );
  const rows = await many<{ date: string; users: number }>(
    client,
    `WITH activity AS (${union})
     SELECT ${SHANGHAI_DAY("updated_at")} AS date, COUNT(DISTINCT user_id)::int AS users
     FROM activity WHERE ${DAY_WINDOW("updated_at", "$2", "$3")}
     GROUP BY 1 ORDER BY 1`,
    [SHANGHAI_TOURNAMENT_ID, start, end],
  );
  return {
    participants: int(totals?.participants),
    savedPredictions: int(totals?.rows),
    todayUsers: int(totals?.today_users),
    todayActions: int(totals?.today_actions),
    rangeUsers: int(totals?.range_users),
    rangeActions: int(totals?.range_actions),
    scoredUsers: int(scored?.users),
    coinTiers: tiers.map((row) => ({ tier: row.tier, users: int(row.users) })),
    staleScores: nullableInt(stale?.users),
    groupRows: int(tableCounts?.group_rows),
    knockoutRows: int(tableCounts?.knockout_rows),
    playoffRows: int(tableCounts?.playoff_rows),
    series: fillSeries(rows, dates, (row) => int(row.users)),
  };
}

/* -------------------------------------------------------------------------- */
/* Voice                                                                      */
/* -------------------------------------------------------------------------- */

type VoiceSection = {
  enabled: boolean;
  activeSessions: number;
  activeMembers: number;
  todaySessions: number;
  rangeSessions: number;
  closedSessions: number;
  typeRows: Array<{ type: string; sessions: number; members: number }>;
  ownerRows: Array<{ kind: string; sessions: number }>;
  series: AnalyticsSeriesPoint[];
};

async function readVoice(client: PoolClient, today: string, start: string, end: string, dates: string[]): Promise<VoiceSection> {
  const active = await one<{ sessions: number; members: number }>(
    client,
    "SELECT COUNT(*)::int AS sessions, COALESCE(SUM(member_count),0)::int AS members FROM voice_sessions WHERE status='ACTIVE'",
  );
  const totals = await one<{ today: number; range: number; closed: number }>(
    client,
    `SELECT
       COUNT(*) FILTER (WHERE ${DAY_WINDOW("created_at", "$1", "$1")})::int AS today,
       COUNT(*) FILTER (WHERE ${DAY_WINDOW("created_at", "$2", "$3")})::int AS range,
       COUNT(*) FILTER (WHERE ${DAY_WINDOW("created_at", "$2", "$3")} AND status='CLOSED')::int AS closed
     FROM voice_sessions`,
    [today, start, end],
  );
  const typeRows = await many<{ type: string; sessions: number; members: number }>(
    client,
    `SELECT code.type, COUNT(*)::int AS sessions, COALESCE(SUM(session.member_count),0)::int AS members
     FROM voice_sessions session JOIN voice_codes code ON code.code=session.code
     WHERE session.status='ACTIVE' GROUP BY 1 ORDER BY 1`,
  );
  const ownerRows = await many<{ kind: string; sessions: number }>(
    client,
    `SELECT CASE WHEN code.owner_user_id IS NULL THEN 'anonymous' ELSE 'registered' END AS kind,
            COUNT(*)::int AS sessions
     FROM voice_sessions session JOIN voice_codes code ON code.code=session.code
     WHERE session.status='ACTIVE' GROUP BY 1 ORDER BY 1`,
  );
  const rows = await many<{ date: string; value: number }>(
    client,
    `SELECT ${SHANGHAI_DAY("created_at")} AS date, COUNT(*)::int AS value
     FROM voice_sessions WHERE ${DAY_WINDOW("created_at", "$1", "$2")}
     GROUP BY 1 ORDER BY 1`,
    [start, end],
  );
  return {
    enabled: process.env.VOICE_ENABLED === "true",
    activeSessions: int(active?.sessions),
    activeMembers: int(active?.members),
    todaySessions: int(totals?.today),
    rangeSessions: int(totals?.range),
    closedSessions: int(totals?.closed),
    typeRows: typeRows.map((row) => ({ type: row.type, sessions: int(row.sessions), members: int(row.members) })),
    ownerRows: ownerRows.map((row) => ({ kind: row.kind, sessions: int(row.sessions) })),
    series: fillSeries(rows, dates, (row) => int(row.value)),
  };
}

/* -------------------------------------------------------------------------- */
/* Store                                                                      */
/* -------------------------------------------------------------------------- */

type StoreSection = {
  buyers: number;
  purchases: number;
  holders: number;
  holdings: number;
  todayBuyers: number;
  todayPurchases: number;
  todaySpend: number;
  rangeBuyers: number;
  rangePurchases: number;
  rangeSpend: number;
  topHoldings: Array<{ id: string; name: string; holders: number }>;
  series: { purchases: AnalyticsSeriesPoint[]; spend: AnalyticsSeriesPoint[] };
};

async function readStore(client: PoolClient, today: string, start: string, end: string, dates: string[]): Promise<StoreSection> {
  const totals = await one<{
    buyers: number; purchases: number; holders: number; holdings: number;
    today_buyers: number; today_purchases: number; today_spend: number;
    range_buyers: number; range_purchases: number; range_spend: number;
  }>(
    client,
    `SELECT
       (SELECT COUNT(DISTINCT user_id)::int FROM user_companion_ownership WHERE acquisition_type='purchase') AS buyers,
       (SELECT COUNT(*)::int FROM user_companion_ownership WHERE acquisition_type='purchase') AS purchases,
       (SELECT COUNT(DISTINCT user_id)::int FROM user_companion_ownership) AS holders,
       (SELECT COUNT(*)::int FROM user_companion_ownership) AS holdings,
       (SELECT COUNT(DISTINCT user_id)::int FROM user_companion_ownership WHERE acquisition_type='purchase' AND ${DAY_WINDOW("acquired_at", "$1", "$1")}) AS today_buyers,
       (SELECT COUNT(*)::int FROM user_companion_ownership WHERE acquisition_type='purchase' AND ${DAY_WINDOW("acquired_at", "$1", "$1")}) AS today_purchases,
       (SELECT COALESCE(SUM(-amount),0)::int FROM companion_points_ledger WHERE type='spend' AND source='companion_purchase' AND ${DAY_WINDOW("created_at", "$1", "$1")}) AS today_spend,
       (SELECT COUNT(DISTINCT user_id)::int FROM user_companion_ownership WHERE acquisition_type='purchase' AND ${DAY_WINDOW("acquired_at", "$2", "$3")}) AS range_buyers,
       (SELECT COUNT(*)::int FROM user_companion_ownership WHERE acquisition_type='purchase' AND ${DAY_WINDOW("acquired_at", "$2", "$3")}) AS range_purchases,
       (SELECT COALESCE(SUM(-amount),0)::int FROM companion_points_ledger WHERE type='spend' AND source='companion_purchase' AND ${DAY_WINDOW("created_at", "$2", "$3")}) AS range_spend`,
    [today, start, end],
  );
  const topRows = await many<{ id: string; holders: number }>(
    client,
    `SELECT companion_id AS id, COUNT(DISTINCT user_id)::int AS holders
     FROM user_companion_ownership GROUP BY 1 ORDER BY holders DESC, id LIMIT 8`,
  );
  const catalog = await safeCatalog();
  const purchaseRows = await many<{ date: string; value: number }>(
    client,
    `SELECT ${SHANGHAI_DAY("acquired_at")} AS date, COUNT(*)::int AS value
     FROM user_companion_ownership WHERE acquisition_type='purchase' AND ${DAY_WINDOW("acquired_at", "$1", "$2")}
     GROUP BY 1 ORDER BY 1`,
    [start, end],
  );
  const spendRows = await many<{ date: string; value: number }>(
    client,
    `SELECT ${SHANGHAI_DAY("created_at")} AS date, COALESCE(SUM(-amount),0)::int AS value
     FROM companion_points_ledger WHERE type='spend' AND source='companion_purchase' AND ${DAY_WINDOW("created_at", "$1", "$2")}
     GROUP BY 1 ORDER BY 1`,
    [start, end],
  );
  return {
    buyers: int(totals?.buyers),
    purchases: int(totals?.purchases),
    holders: int(totals?.holders),
    holdings: int(totals?.holdings),
    todayBuyers: int(totals?.today_buyers),
    todayPurchases: int(totals?.today_purchases),
    todaySpend: int(totals?.today_spend),
    rangeBuyers: int(totals?.range_buyers),
    rangePurchases: int(totals?.range_purchases),
    rangeSpend: int(totals?.range_spend),
    topHoldings: topRows.map((row) => ({ id: row.id, name: companionById(catalog, row.id)?.name ?? row.id, holders: int(row.holders) })),
    series: {
      purchases: fillSeries(purchaseRows, dates, (row) => int(row.value)),
      spend: fillSeries(spendRows, dates, (row) => int(row.value)),
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Announcements                                                              */
/* -------------------------------------------------------------------------- */

type AnnouncementSection = {
  active: number;
  todayUsers: number;
  todayActions: number;
  rangeUsers: number;
  rangeActions: number;
  top: Array<{ id: string; title: string; version: number; audience: string; users: number }>;
  series: AnalyticsSeriesPoint[];
};

async function readAnnouncements(client: PoolClient, today: string, start: string, end: string, dates: string[]): Promise<AnnouncementSection> {
  const active = await one<{ value: number }>(
    client,
    `SELECT COUNT(*)::int AS value FROM announcements
     WHERE is_active AND (starts_at IS NULL OR starts_at <= clock_timestamp())
       AND (ends_at IS NULL OR ends_at > clock_timestamp())`,
  );
  const totals = await one<{ today_users: number; today_actions: number; range_users: number; range_actions: number }>(
    client,
    `SELECT
       COUNT(DISTINCT user_id) FILTER (WHERE ${DAY_WINDOW("acknowledged_at", "$1", "$1")})::int AS today_users,
       COUNT(*) FILTER (WHERE ${DAY_WINDOW("acknowledged_at", "$1", "$1")})::int AS today_actions,
       COUNT(DISTINCT user_id) FILTER (WHERE ${DAY_WINDOW("acknowledged_at", "$2", "$3")})::int AS range_users,
       COUNT(*) FILTER (WHERE ${DAY_WINDOW("acknowledged_at", "$2", "$3")})::int AS range_actions
     FROM announcement_acknowledgements`,
    [today, start, end],
  );
  const top = await many<{ id: string; title: string; version: number; audience: string; users: number }>(
    client,
    `SELECT announcement.id::text AS id, announcement.title, announcement.version, announcement.audience,
            COUNT(DISTINCT acknowledgement.user_id)::int AS users
     FROM announcements announcement
     LEFT JOIN announcement_acknowledgements acknowledgement
       ON acknowledgement.announcement_id=announcement.id AND acknowledgement.version=announcement.version
     WHERE announcement.is_active
       AND (announcement.starts_at IS NULL OR announcement.starts_at <= clock_timestamp())
       AND (announcement.ends_at IS NULL OR announcement.ends_at > clock_timestamp())
     GROUP BY announcement.id::text, announcement.title, announcement.version, announcement.audience
     ORDER BY users DESC, announcement.title LIMIT 5`,
  );
  const rows = await many<{ date: string; value: number }>(
    client,
    `SELECT ${SHANGHAI_DAY("acknowledged_at")} AS date, COUNT(*)::int AS value
     FROM announcement_acknowledgements WHERE ${DAY_WINDOW("acknowledged_at", "$1", "$2")}
     GROUP BY 1 ORDER BY 1`,
    [start, end],
  );
  return {
    active: int(active?.value),
    todayUsers: int(totals?.today_users),
    todayActions: int(totals?.today_actions),
    rangeUsers: int(totals?.range_users),
    rangeActions: int(totals?.range_actions),
    top: top.map((row) => ({ id: row.id, title: row.title, version: int(row.version), audience: row.audience, users: int(row.users) })),
    series: fillSeries(rows, dates, (row) => int(row.value)),
  };
}

/* -------------------------------------------------------------------------- */
/* Danmu (existing upstream API; never local message history)                  */
/* -------------------------------------------------------------------------- */

type DanmuSection = {
  available: boolean;
  todayMessages: number | null;
  rangeMessages: number | null;
  series: AnalyticsSeriesPoint[];
  note: string;
};

let danmuCache: { scope: "day" | "30d"; expiresAt: number; data: DanmuSection } | null = null;

async function readDanmu(range: ReturnType<typeof analyticsDateRange>): Promise<DanmuSection> {
  const scope = range.key === "today" ? "day" : "30d";
  const ttl = scope === "day" ? 60_000 : 300_000;
  if (danmuCache?.scope === scope && danmuCache.expiresAt > Date.now()) {
    return filterDanmuCache(danmuCache.data, range);
  }
  try {
    const result = await getDanmuCounts(scope);
    const daily = new Map<string, number>();
    for (const item of result.items) {
      const date = getShanghaiDateString(new Date(item.bucketAt));
      daily.set(date, (daily.get(date) ?? 0) + item.messageCount);
    }
    const data: DanmuSection = {
      available: true,
      todayMessages: scope === "day" ? result.summary.messageCount : null,
      rangeMessages: null,
      series: Array.from(daily, ([date, value]) => ({ date, value })),
      note: "来源为弹幕监听器现有统计接口；不是本地历史库，且不提供发送者去重。",
    };
    danmuCache = { scope, expiresAt: Date.now() + ttl, data };
    return filterDanmuCache(data, range);
  } catch {
    return {
      available: false,
      todayMessages: null,
      rangeMessages: null,
      series: [],
      note: "弹幕监听器统计暂不可用；本地只保存精选 Top 内容，不能据此推算全量消息或互动人数。",
    };
  }
}

function filterDanmuCache(data: DanmuSection, range: ReturnType<typeof analyticsDateRange>): DanmuSection {
  const allowed = new Set(range.dates);
  const series = data.series.filter((point) => allowed.has(point.date));
  return {
    ...data,
    todayMessages: series.find((point) => point.date === range.endDate)?.value
      ?? (range.key === "today" ? data.todayMessages : 0),
    rangeMessages: series.reduce((sum, point) => sum + point.value, 0),
    series,
  };
}

/* -------------------------------------------------------------------------- */
/* Operations                                                                 */
/* -------------------------------------------------------------------------- */

type OperationsSection = {
  health: "ok" | "degraded";
  pool: { total: number; idle: number; waiting: number; max: number };
  staleSessions: number;
  configurationErrors: number;
  activeAnnouncements: number;
  scheduledJobs: false;
  apiErrorTelemetry: false;
  settlementTelemetry: false;
};

async function readOperations(client: PoolClient, activeAnnouncements: number): Promise<OperationsSection> {
  const stale = await one<{ value: number }>(
    client,
    `SELECT COUNT(*)::int AS value FROM companion_sessions
     WHERE ended_at IS NULL
       AND (last_heartbeat_at IS NULL OR last_heartbeat_at <= clock_timestamp() - make_interval(secs => $1))`,
    [COMPANION_MAX_GAP_SECONDS],
  );
  const pool = getDatabasePool();
  const configurationErrors = runtimeConfigurationErrors();
  return {
    health: configurationErrors.length ? "degraded" : "ok",
    pool: {
      total: pool?.totalCount ?? 0,
      idle: pool?.idleCount ?? 0,
      waiting: pool?.waitingCount ?? 0,
      max: 10,
    },
    staleSessions: int(stale?.value),
    configurationErrors: configurationErrors.length,
    activeAnnouncements,
    scheduledJobs: false,
    apiErrorTelemetry: false,
    settlementTelemetry: false,
  };
}

/* -------------------------------------------------------------------------- */
/* Snapshot                                                                   */
/* -------------------------------------------------------------------------- */

export type AnalyticsSnapshot = {
  today: string;
  range: ReturnType<typeof analyticsDateRange>;
  users: UserSection;
  traffic: TrafficSection;
  map: MapSection;
  companion: CompanionSection;
  checkin: CheckinSection;
  ratings: RatingSection;
  comments: CommentSection;
  notes: NoteSection;
  predictions: PredictionSection;
  voice: VoiceSection;
  store: StoreSection;
  announcements: AnnouncementSection;
  danmu: DanmuSection;
  operations: OperationsSection;
};

export async function readCompanionLive(now = new Date()): Promise<{ authority: CompanionAuthorityView; current: CompanionCurrent; warnings: string[] }> {
  const pool = getDatabasePool();
  if (!pool) throw new AnalyticsUnavailableError("数据库尚未配置。");
  const authority = await readCompanionAuthority(now);
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await client.query(`SET LOCAL statement_timeout = ${QUERY_TIMEOUT_MS}`);
    const catalog = await safeCatalog();
    const current = await readCompanionCurrent(client, authority, catalog);
    await client.query("COMMIT");
    const warnings =
      authority.status === "unknown"
        ? ["直播权威状态未知，当前积分资格人数无法确认。"]
        : authority.status === "offline"
          ? ["直播已结束，当前积分资格为 0；会话仍可能在线。"]
          : [];
    return { authority, current, warnings };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function readAnalyticsSnapshot(rangeKey: AnalyticsRangeKey, now = new Date()): Promise<AnalyticsSnapshot> {
  const pool = getDatabasePool();
  if (!pool) throw new AnalyticsUnavailableError("数据库尚未配置。");
  const today = shanghaiToday(now);
  const range = analyticsDateRange(rangeKey, today);
  const authority = await readCompanionAuthority(now);
  const danmuPromise = readDanmu(range);
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await client.query(`SET LOCAL statement_timeout = ${QUERY_TIMEOUT_MS}`);
    // One pooled client is used deliberately: pg does not support concurrent
    // queries on the same connection, and a single snapshot keeps sections aligned.
    const users = await readUsers(client, today, range.startDate, range.endDate);
    const traffic = await readTraffic(client, today, range.startDate, range.endDate);
    const map = await readMap(client, today, range.startDate, range.endDate);
    const companion = await readCompanion(client, authority, today, range.startDate, range.endDate, range.dates);
    const checkin = await readCheckin(client, today, range.startDate, range.endDate, range.dates);
    const ratings = await readRatings(client, today, range.startDate, range.endDate, range.dates);
    const comments = await readComments(client, today, range.startDate, range.endDate, range.dates);
    const notes = await readNotes(client, today, range.startDate, range.endDate, range.dates);
    const predictions = await readPredictions(client, today, range.startDate, range.endDate, range.dates);
    const voice = await readVoice(client, today, range.startDate, range.endDate, range.dates);
    const store = await readStore(client, today, range.startDate, range.endDate, range.dates);
    const announcements = await readAnnouncements(client, today, range.startDate, range.endDate, range.dates);
    const operations = await readOperations(client, announcements.active);
    await client.query("COMMIT");
    return {
      today,
      range,
      users,
      traffic,
      map,
      companion,
      checkin,
      ratings,
      comments,
      notes,
      predictions,
      voice,
      store,
      announcements,
      danmu: await danmuPromise,
      operations,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
