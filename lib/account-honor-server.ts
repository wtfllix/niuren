import "server-only";
import type { PoolClient } from "pg";
import { getDatabasePool } from "@/lib/database";
import { ACCOUNT_HONORS, isKnownHonorId, type AccountHonorCollectionItem, type EventStickerProgress, type HonorDefinition } from "@/lib/account-honors";
import { AccountError, accountLifecycle, type AccountSession } from "@/lib/account-server";

export type UserHonor = {
  id: string;
  unlockedAt: string;
  source: string;
};

const checkinTargets: Record<string, number> = { checkin_7: 7, checkin_30: 30, checkin_100: 100, checkin_365: 365 };

export function buildUserHonorCollection(
  ownedHonors: UserHonor[],
  totalCheckinDays: number,
  definitions: readonly HonorDefinition[] = ACCOUNT_HONORS,
  eventProgress?: ReadonlyMap<string, EventStickerProgress>,
): AccountHonorCollectionItem[] {
  const ownedMap = new Map(ownedHonors.map((honor) => [honor.id, honor]));
  return definitions
    .map((definition, index) => ({ definition, index, owned: ownedMap.get(definition.id) }))
    .filter(({ definition, owned }) => definition.public !== false || Boolean(owned))
    .sort((a, b) => Number(Boolean(b.owned)) - Number(Boolean(a.owned))
      || (a.definition.sortOrder ?? a.index) - (b.definition.sortOrder ?? b.index))
    .map(({ definition, index, owned }): AccountHonorCollectionItem => {
      if (definition.secret && !owned) return {
        id: `hidden-honor-${index}`,
        label: "隐藏荣誉",
        english: "HIDDEN HONOR",
        type: "sticker",
        shape: "circle",
        owned: false,
        unlockedAt: null,
        unlockDescription: "解锁后揭晓",
        secret: true,
        progress: null,
      };
      const target = !owned ? checkinTargets[definition.id] : undefined;
      const eventActivity = !owned && definition.category === "event" && definition.type === "sticker"
        ? eventProgress?.get(definition.id) ?? { rated: false, commented: false }
        : undefined;
      return {
        id: definition.id,
        label: definition.label,
        english: definition.english,
        type: definition.type,
        shape: definition.shape,
        imageUrl: definition.imageUrl,
        limited: definition.limited,
        category: definition.category,
        owned: Boolean(owned),
        unlockedAt: owned?.unlockedAt ?? null,
        unlockDescription: definition.unlockDescription,
        secret: Boolean(definition.secret),
        progress: target ? { current: Math.min(Math.max(0, totalCheckinDays), target), target, unit: "天" } : null,
        requirements: eventActivity
          ? [
              { label: "行程评分", done: eventActivity.rated },
              { label: "留言审核通过", done: eventActivity.commented },
            ]
          : undefined,
      };
    });
}

type HonorQuery = Pick<PoolClient, "query">;

function knownRows<T extends { honor_id: string }>(rows: T[], userId: string) {
  return rows.filter((row) => {
    if (isKnownHonorId(row.honor_id)) return true;
    console.warn("[account-honors] Ignoring orphan honor ID.", { userId, honorId: row.honor_id });
    return false;
  });
}

export async function getUserHonors(userId: string): Promise<UserHonor[]> {
  const result = await getDatabasePool()!.query<{ honor_id: string; unlocked_at: Date; source: string }>(
    `SELECT honor_id, unlocked_at, source
     FROM user_honors WHERE user_id=$1 ORDER BY unlocked_at ASC, honor_id ASC`,
    [userId],
  );
  return knownRows(result.rows, userId).map((row) => ({
    id: row.honor_id,
    unlockedAt: row.unlocked_at.toISOString(),
    source: row.source,
  }));
}

export async function getUserHonorDisplay(userId: string): Promise<string[]> {
  const result = await getDatabasePool()!.query<{ honor_id: string }>(
    `SELECT honor_id FROM user_honor_display WHERE user_id=$1 ORDER BY slot ASC`,
    [userId],
  );
  return knownRows(result.rows, userId).map((row) => row.honor_id);
}

export async function grantUserHonor({
  userId,
  honorId,
  source,
  unlockedAt,
  metadata,
  database = getDatabasePool()!,
}: {
  userId: string;
  honorId: string;
  source: string;
  unlockedAt?: Date;
  metadata?: Record<string, unknown>;
  database?: HonorQuery;
}) {
  if (!isKnownHonorId(honorId)) throw new AccountError("未知的牛棚荣誉。", 400);
  const result = await database.query(
    `INSERT INTO user_honors (user_id,honor_id,unlocked_at,source,metadata)
     VALUES ($1,$2,COALESCE($3,NOW()),$4,$5::jsonb)
     ON CONFLICT (user_id,honor_id) DO NOTHING RETURNING honor_id`,
    [userId, honorId, unlockedAt ?? null, source, JSON.stringify(metadata ?? {})],
  );
  return { granted: Boolean(result.rowCount), honorId };
}

export async function revokeUserHonor(userId: string, honorId: string, database: HonorQuery = getDatabasePool()!) {
  if (!isKnownHonorId(honorId)) throw new AccountError("未知的牛棚荣誉。", 400);
  const result = await database.query(
    "DELETE FROM user_honors WHERE user_id=$1 AND honor_id=$2",
    [userId, honorId],
  );
  return { revoked: Boolean(result.rowCount), honorId };
}

function validateHonorIds(honorIds: string[]) {
  if (honorIds.length > 8) throw new AccountError("最多展示 8 个牛棚荣誉。", 400);
  if (new Set(honorIds).size !== honorIds.length) throw new AccountError("展示荣誉不能重复。", 400);
  if (honorIds.some((id) => !isKnownHonorId(id))) throw new AccountError("包含未知的牛棚荣誉。", 400);
}

export async function saveUserHonorDisplay(session: AccountSession, honorIds: string[]) {
  validateHonorIds(honorIds);
  return accountLifecycle(session, async (client) => {
    if (honorIds.length) {
      const owned = await client.query<{ honor_id: string }>(
        "SELECT honor_id FROM user_honors WHERE user_id=$1 AND honor_id=ANY($2::text[])",
        [session.user.id, honorIds],
      );
      if (owned.rowCount !== honorIds.length) throw new AccountError("只能展示自己已获得的牛棚荣誉。", 403);
    }
    await client.query("DELETE FROM user_honor_display WHERE user_id=$1", [session.user.id]);
    if (honorIds.length) {
      await client.query(
        `INSERT INTO user_honor_display (user_id,honor_id,slot,updated_at)
         SELECT $1, entry.honor_id, entry.ordinality::smallint, NOW()
         FROM UNNEST($2::text[]) WITH ORDINALITY AS entry(honor_id, ordinality)`,
        [session.user.id, honorIds],
      );
    }
    const saved = await client.query<{ honor_id: string }>(
      "SELECT honor_id FROM user_honor_display WHERE user_id=$1 ORDER BY slot ASC",
      [session.user.id],
    );
    return saved.rows.map((row) => row.honor_id);
  });
}
