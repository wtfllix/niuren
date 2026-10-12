import "server-only";
import { getDatabasePool } from "@/lib/database";
import { accountProfile, type AccountSession } from "@/lib/account-server";
import { getUserHonorDisplay } from "@/lib/account-honor-server";
import { getHonorById } from "@/lib/account-honors";
import { CompanionError } from "./config";
import { CompanionRepository } from "./repository";
import { getCompanionLiveAuthority } from "./live-status";

export function companionRepository() {
  const pool = getDatabasePool();
  if (!pool) throw new CompanionError("陪伴服务暂时不可用。", 503, "COMPANION_UNAVAILABLE");
  return new CompanionRepository(pool);
}

export async function companionUserStats(session: AccountSession | null) {
  if (!session) return { user: null, stats: null, broadcast: null };
  const repository = companionRepository();
  const userId = session.user.id;
  const authority = await getCompanionLiveAuthority();
  const [profile, avatar, display, stats, broadcast] = await Promise.all([
    accountProfile(userId),
    repository.pool.query<{ image: string | null }>("SELECT image FROM auth_users WHERE id=$1", [userId]),
    getUserHonorDisplay(userId),
    repository.readStats(userId),
    repository.readBroadcast(userId, authority),
  ]);
  const honor = display.map(getHonorById).find((value) => Boolean(value));
  return {
    user: {
      id: userId, publicNumber: profile.publicNumber, name: profile.name,
      avatarUrl: avatar.rows[0]?.image ?? null,
      honor: honor ? { id: honor.id, label: honor.label, type: honor.type, shape: honor.shape, imageUrl: honor.imageUrl ?? null } : null,
    },
    stats,
    broadcast,
  };
}
