import "server-only";
import type { PoolClient } from "pg";
import { getDatabasePool } from "@/lib/database";
import { accountInteractionHash, getAuth } from "@/lib/auth";
import { authEnabled } from "@/lib/auth-config";
import { people } from "@/lib/content";
import { timelineEvents } from "@/lib/timeline-events";
import { isValidNiuAddress } from "@/lib/account-residences";
import { reconcileEventStickers } from "@/lib/event-sticker-server";

export type AccountSession = NonNullable<Awaited<ReturnType<ReturnType<typeof getAuth>["api"]["getSession"]>>>;
export class AccountError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export const accountSections = {
  notes: { table: "niuren_notes", key: "id", label: "便利贴", type: "content" },
  personComments: { table: "person_comments", key: "id", label: "人物留言", type: "content" },
  eventComments: { table: "event_comments", key: "id", label: "事件留言", type: "content" },
  personRatings: { table: "ratings", key: "person_id", label: "人物评分", type: "rating" },
  eventRatings: { table: "event_ratings", key: "event_id", label: "事件评分", type: "rating" },
  noteLikes: { table: "niuren_note_likes", key: "note_id", label: "便利贴点赞", type: "reaction" },
  danmuLikes: { table: "danmu_hot_likes", key: "item_id", label: "弹幕点赞", type: "reaction" },
  danmuFavorites: { table: "danmu_hot_favorites", key: "item_id", label: "弹幕收藏", type: "reaction" },
} as const;
export type AccountSection = keyof typeof accountSections;

export async function accountSession(headers: Headers) {
  if (!authEnabled()) return null;
  const session = await getAuth().api.getSession({ headers });
  return session && !session.user.banned ? session : null;
}

export async function requireAccount(headers: Headers) {
  const session = await accountSession(headers);
  if (!session) throw new AccountError("请先登录。", 401);
  return session;
}

export async function accountLifecycle<T>(session: AccountSession, action: (client: PoolClient, hash: string) => Promise<T>) {
  const client = await getDatabasePool()!.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(731126, 11)");
    const valid = await client.query(
      `SELECT account.id FROM auth_users account JOIN auth_sessions session ON session."userId" = account.id
       WHERE account.id = $1 AND session.id = $2 AND session."expiresAt" > NOW() AND NOT account.banned`,
      [session.user.id, session.session.id],
    );
    if (!valid.rowCount) throw new AccountError("登录已失效，请重新登录。", 401);
    const result = await action(client, accountInteractionHash(session.user.id));
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

async function interactionCounts(client: Pick<PoolClient, "query">, hash: string) {
  const counts: Record<string, number> = {};
  for (const [section, definition] of Object.entries(accountSections)) {
    const result = await client.query<{ count: number }>(`SELECT COUNT(*)::integer AS count FROM ${definition.table} WHERE device_id_hash = $1`, [hash]);
    counts[section] = result.rows[0].count;
  }
  return counts;
}

export async function pendingImports(userId: string) {
  const pool = getDatabasePool()!;
  const result = await pool.query<{ anonymous_hash: string; created_at: Date }>(
    `SELECT pending.anonymous_hash, pending.created_at FROM auth_pending_imports pending
     JOIN interaction_identities identity ON identity.id = pending.anonymous_hash
     WHERE pending.user_id = $1 AND identity.kind = 'anonymous' ORDER BY pending.created_at DESC`, [userId],
  );
  const pending = [];
  for (const row of result.rows) {
    const counts = await interactionCounts(pool, row.anonymous_hash);
    if (Object.values(counts).some(Boolean)) pending.push({ id: row.anonymous_hash, createdAt: row.created_at.toISOString(), counts });
  }
  return pending;
}

export async function accountProfile(userId: string) {
  const result = await getDatabasePool()!.query<{ role: "user" | "admin"; name: string; public_number: number; public_number_revealed_at: Date | null; selected_resident_status_id: string | null; niu_address: string | null; locationProvince: string | null; locationCity: string | null; locationUpdatedAt: Date | null }>(
    'SELECT role, name, public_number, public_number_revealed_at, selected_resident_status_id, niu_address,"locationProvince","locationCity","locationUpdatedAt" FROM auth_users WHERE id=$1',
    [userId],
  );
  if (!result.rowCount) throw new AccountError("账号不存在。", 404);
  return {
    role: result.rows[0].role,
    name: result.rows[0].name,
    publicNumber: result.rows[0].public_number,
    revealNumber: result.rows[0].public_number_revealed_at === null,
    selectedResidentStatusId: result.rows[0].selected_resident_status_id,
    niuAddress: result.rows[0].niu_address,
    locationProvince: result.rows[0].locationProvince,
    locationCity: result.rows[0].locationCity,
    locationUpdatedAt: result.rows[0].locationUpdatedAt,
  };
}

export async function updateAccountNiuAddress(session: AccountSession, niuAddress: string) {
  return accountLifecycle(session, async (client) => {
    // Accept either a curated NIU residence or the map address snapshot for this account.
    const profile = await client.query<{ province: string | null; city: string | null }>(
      'SELECT "locationProvince" AS province,"locationCity" AS city FROM auth_users WHERE id=$1',
      [session.user.id],
    );
    if (!profile.rowCount) throw new AccountError("账号不存在。", 404);
    if (!isValidNiuAddress(niuAddress, profile.rows[0].province, profile.rows[0].city)) throw new AccountError("请选择有效的牛棚住址。", 400);
    const result = await client.query<{ niu_address: string }>(
      'UPDATE auth_users SET niu_address=$1,"updatedAt"=NOW() WHERE id=$2 RETURNING niu_address',
      [niuAddress, session.user.id],
    );
    if (!result.rowCount) throw new AccountError("账号不存在。", 404);
    return { niuAddress: result.rows[0].niu_address };
  });
}

export async function updateAccountName(session: AccountSession, name: string) {
  return accountLifecycle(session, async (client) => {
    const result = await client.query<{ name: string; updatedAt: Date }>(
      `UPDATE auth_users SET name=$1,"updatedAt"=NOW() WHERE id=$2 RETURNING name,"updatedAt"`,
      [name, session.user.id],
    );
    if (!result.rowCount) throw new AccountError("账号不存在。", 404);
    return { name: result.rows[0].name, updatedAt: result.rows[0].updatedAt.toISOString() };
  });
}

export async function acknowledgePublicNumber(session: AccountSession) {
  return accountLifecycle(session, async (client) => {
    const result = await client.query<{ public_number: number }>(
      `UPDATE auth_users SET public_number_revealed_at=COALESCE(public_number_revealed_at,NOW()), "updatedAt"=NOW()
       WHERE id=$1 RETURNING public_number`,
      [session.user.id],
    );
    return { publicNumber: result.rows[0].public_number };
  });
}

async function affectedTargets(client: PoolClient, hashes: string[]) {
  const targets: Record<string, string[]> = {};
  for (const section of ["personRatings", "eventRatings", "noteLikes", "danmuLikes", "danmuFavorites"] as const) {
    const { table, key } = accountSections[section];
    const result = await client.query<{ id: string }>(`SELECT DISTINCT ${key}::text AS id FROM ${table} WHERE device_id_hash = ANY($1::text[])`, [hashes]);
    targets[section] = result.rows.map((row) => row.id);
  }
  return targets;
}

async function refreshCounts(client: PoolClient, targets: Record<string, string[]>) {
  for (const [section, aggregate] of [["personRatings", "rating_aggregates"], ["eventRatings", "event_rating_aggregates"]] as const) {
    const { table, key } = accountSections[section];
    const ids = targets[section];
    if (!ids?.length) continue;
    await client.query(
      `INSERT INTO ${aggregate} (${key}, rating_count, rating_sum, star_1, star_2, star_3, star_4, star_5, updated_at)
       SELECT target.id, COUNT(rating.score)::integer, COALESCE(SUM(rating.score),0)::integer,
         COUNT(*) FILTER (WHERE score=1)::integer, COUNT(*) FILTER (WHERE score=2)::integer,
         COUNT(*) FILTER (WHERE score=3)::integer, COUNT(*) FILTER (WHERE score=4)::integer,
         COUNT(*) FILTER (WHERE score=5)::integer, NOW()
       FROM UNNEST($1::text[]) AS target(id) LEFT JOIN ${table} rating ON rating.${key} = target.id GROUP BY target.id
       ON CONFLICT (${key}) DO UPDATE SET rating_count=EXCLUDED.rating_count, rating_sum=EXCLUDED.rating_sum,
         star_1=EXCLUDED.star_1, star_2=EXCLUDED.star_2, star_3=EXCLUDED.star_3, star_4=EXCLUDED.star_4,
         star_5=EXCLUDED.star_5, updated_at=NOW()`, [ids],
    );
  }
  if (targets.noteLikes?.length) await client.query(
    `UPDATE niuren_notes note SET like_count = (SELECT COUNT(*) FROM niuren_note_likes reaction WHERE reaction.note_id=note.id)
     WHERE note.id = ANY($1::bigint[])`, [targets.noteLikes],
  );
  const hotIds = [...new Set([...(targets.danmuLikes || []), ...(targets.danmuFavorites || [])])];
  if (hotIds.length) await client.query(
    `UPDATE danmu_hot_items item SET
       like_count=(SELECT COUNT(*) FROM danmu_hot_likes reaction WHERE reaction.item_id=item.id),
       favorite_count=(SELECT COUNT(*) FROM danmu_hot_favorites reaction WHERE reaction.item_id=item.id), updated_at=NOW()
     WHERE item.id = ANY($1::text[])`, [hotIds],
  );
}

export async function mergeAnonymousData(session: AccountSession, source: string) {
  return accountLifecycle(session, async (client, target) => {
    const identity = await client.query<{ kind: string; user_id: string | null }>("SELECT kind, user_id FROM interaction_identities WHERE id=$1", [source]);
    if (identity.rows[0]?.kind === "retired" && identity.rows[0].user_id === session.user.id) return { merged: true };
    const proof = await client.query("SELECT 1 FROM auth_pending_imports WHERE user_id=$1 AND anonymous_hash=$2", [session.user.id, source]);
    if (!proof.rowCount || identity.rows[0]?.kind !== "anonymous") throw new AccountError("这份匿名数据已不可合并。", 409);
    const counts = await interactionCounts(client, source);
    const targets = await affectedTargets(client, [source, target]);
    for (const { table, key, type } of Object.values(accountSections)) {
      if (type === "content") {
        await client.query(`UPDATE ${table} SET device_id_hash=$2 WHERE device_id_hash=$1`, [source, target]);
      } else if (type === "rating") {
        await client.query(
          `INSERT INTO ${table} (${key}, device_id_hash, score, created_at, updated_at)
           SELECT ${key}, $2, score, created_at, updated_at FROM ${table} WHERE device_id_hash=$1
           ON CONFLICT (${key}, device_id_hash) DO UPDATE SET score=EXCLUDED.score, updated_at=EXCLUDED.updated_at`, [source, target],
        );
        await client.query(`DELETE FROM ${table} WHERE device_id_hash=$1`, [source]);
      } else {
        await client.query(`INSERT INTO ${table} (${key}, device_id_hash, created_at) SELECT ${key}, $2, created_at FROM ${table} WHERE device_id_hash=$1 ON CONFLICT DO NOTHING`, [source, target]);
        await client.query(`DELETE FROM ${table} WHERE device_id_hash=$1`, [source]);
      }
    }
    await refreshCounts(client, targets);
    await reconcileEventStickers(client, { userId: session.user.id, deviceHash: target });
    await client.query("UPDATE interaction_identities SET kind='retired', user_id=$2 WHERE id=$1", [source, session.user.id]);
    await client.query("DELETE FROM auth_pending_imports WHERE anonymous_hash=$1", [source]);
    await client.query("INSERT INTO auth_audit_events (action,user_id,actor,details) VALUES ('merge',$1,$1,$2)", [session.user.id, JSON.stringify({ counts })]);
    return { merged: true };
  });
}

export async function accountItems(userId: string, section: AccountSection, page: number) {
  const { table, key, type } = accountSections[section];
  const pool = getDatabasePool()!;
  const hash = accountInteractionHash(userId);
  let extra = type === "content" ? "item.content, item.status" : type === "rating" ? "item.score" : "NULL::text AS content";
  if (section === "notes") extra += ", item.nickname";
  if (section === "noteLikes") extra = "(SELECT content FROM niuren_notes WHERE id=item.note_id AND status='approved') AS content";
  if (section === "danmuLikes" || section === "danmuFavorites") extra = "(SELECT display_content FROM danmu_hot_items WHERE id=item.item_id AND status='published') AS content";
  const result = await pool.query(
    `SELECT item.${key}::text AS id, item.created_at AS "createdAt", ${extra}
     FROM ${table} item WHERE device_id_hash=$1 ORDER BY item.created_at DESC,item.${key} DESC LIMIT 21 OFFSET $2`, [hash, page * 20],
  );
  const items = result.rows.slice(0, 20).map((row) => ({
    ...row,
    title: section === "personRatings" ? people.find((person) => person.id === row.id)?.name || "已移除的人物"
      : section === "eventRatings" ? timelineEvents.find((event) => event.id === row.id)?.title || "已移除的事件" : undefined,
  }));
  return { items, hasMore: result.rows.length > 20 };
}

export async function deleteAccountContent(session: AccountSession, section: AccountSection, id: string) {
  if (accountSections[section].type !== "content") throw new AccountError("请在对应页面修改评分或取消互动。");
  return accountLifecycle(session, async (client, hash) => {
    const { table } = accountSections[section];
    const result = await client.query(`DELETE FROM ${table} WHERE id=$1 AND device_id_hash=$2`, [id, hash]);
    if (!result.rowCount) throw new AccountError("内容不存在或不属于当前账号。", 404);
    await client.query("INSERT INTO auth_audit_events (action,user_id,actor,details) VALUES ('delete-content',$1,$1,$2)", [session.user.id, JSON.stringify({ section, id })]);
    return { deleted: true };
  });
}

export async function deleteAccount(session: AccountSession) {
  return accountLifecycle(session, async (client, hash) => {
    const targets = await affectedTargets(client, [hash]);
    for (const { table } of Object.values(accountSections)) await client.query(`DELETE FROM ${table} WHERE device_id_hash=$1`, [hash]);
    await refreshCounts(client, targets);
    await client.query("UPDATE interaction_identities SET kind='retired' WHERE user_id=$1", [session.user.id]);
    await client.query("DELETE FROM auth_verifications WHERE identifier=$1", [`sign-in-otp-${session.user.email}`]);
    await client.query("DELETE FROM auth_users WHERE id=$1", [session.user.id]);
    await client.query("INSERT INTO auth_audit_events (action,user_id,actor) VALUES ('delete-account',$1,$1)", [session.user.id]);
    return { deleted: true };
  });
}

export async function revokeSessions(session: AccountSession, all: boolean) {
  return accountLifecycle(session, async (client) => {
    await client.query(`DELETE FROM auth_sessions WHERE "userId"=$1 ${all ? "" : "AND id=$2"}`, all ? [session.user.id] : [session.user.id, session.session.id]);
    return { signedOut: true };
  });
}

export async function setAccountBan(id: string, banned: boolean, actor: string) {
  const client = await getDatabasePool()!.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(731126, 11)");
    const result = await client.query('UPDATE auth_users SET banned=$2, "updatedAt"=NOW() WHERE id=$1', [id, banned]);
    if (!result.rowCount) throw new AccountError("账号不存在。", 404);
    if (banned) await client.query('DELETE FROM auth_sessions WHERE "userId"=$1', [id]);
    await client.query("INSERT INTO auth_audit_events (action,user_id,actor) VALUES ($1,$2,$3)", [banned ? "ban" : "unban", id, actor]);
    await client.query("COMMIT");
    return { banned };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}
