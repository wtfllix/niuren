import "server-only";
import { getDatabasePool } from "@/lib/database";
import {
  isKnownQuickLinkId,
  MAX_CUSTOM_QUICK_LINKS,
  type HomeQuickLinkPresetId,
} from "@/lib/home-quick-links";
import { AccountError, accountLifecycle, type AccountSession } from "@/lib/account-server";

function isUndefinedTableError(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code?: string }).code === "42P01",
  );
}

function validateQuickLinkIds(quickLinkIds: string[]): asserts quickLinkIds is HomeQuickLinkPresetId[] {
  if (quickLinkIds.length > MAX_CUSTOM_QUICK_LINKS) {
    throw new AccountError(`最多配置 ${MAX_CUSTOM_QUICK_LINKS} 个快捷入口。`, 400);
  }
  if (new Set(quickLinkIds).size !== quickLinkIds.length) {
    throw new AccountError("快捷入口不能重复。", 400);
  }
  if (quickLinkIds.some((id) => !isKnownQuickLinkId(id))) {
    throw new AccountError("包含未知或已下线的快捷入口。", 400);
  }
}

export async function getUserHomeQuickLinks(userId: string): Promise<HomeQuickLinkPresetId[]> {
  try {
    const result = await getDatabasePool()!.query<{ preset_id: string }>(
      `SELECT preset_id
       FROM user_home_quick_links
       WHERE user_id=$1
       ORDER BY slot ASC`,
      [userId],
    );
    const valid: HomeQuickLinkPresetId[] = [];
    for (const row of result.rows) {
      if (isKnownQuickLinkId(row.preset_id)) {
        valid.push(row.preset_id);
      } else {
        console.warn("[home-quick-links] Ignoring unknown or retired preset ID.", {
          userId,
          presetId: row.preset_id,
        });
      }
    }
    return valid.slice(0, MAX_CUSTOM_QUICK_LINKS);
  } catch (error) {
    if (isUndefinedTableError(error)) {
      console.warn("[home-quick-links] Table user_home_quick_links not migrated yet; falling back to empty list.");
      return [];
    }
    throw error;
  }
}

export async function saveUserHomeQuickLinks(
  session: AccountSession,
  quickLinkIds: string[],
): Promise<HomeQuickLinkPresetId[]> {
  validateQuickLinkIds(quickLinkIds);
  try {
    return await accountLifecycle(session, async (client) => {
      await client.query("DELETE FROM user_home_quick_links WHERE user_id=$1", [session.user.id]);
      if (quickLinkIds.length) {
        await client.query(
          `INSERT INTO user_home_quick_links (user_id, preset_id, slot, updated_at)
           SELECT $1, entry.preset_id, entry.ordinality::smallint, NOW()
           FROM UNNEST($2::text[]) WITH ORDINALITY AS entry(preset_id, ordinality)`,
          [session.user.id, quickLinkIds],
        );
      }
      const saved = await client.query<{ preset_id: string }>(
        "SELECT preset_id FROM user_home_quick_links WHERE user_id=$1 ORDER BY slot ASC",
        [session.user.id],
      );
      return saved.rows
        .map((row) => row.preset_id)
        .filter((id): id is HomeQuickLinkPresetId => isKnownQuickLinkId(id));
    });
  } catch (error) {
    if (isUndefinedTableError(error)) {
      throw new AccountError("快捷入口配置暂未就绪，请稍后再试。", 503);
    }
    throw error;
  }
}
