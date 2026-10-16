import "server-only";
import type { NextRequest } from "next/server";
import { authEnabled } from "@/lib/auth-config";
import { getAuth, accountInteractionHash } from "@/lib/auth";
import { getDatabasePool } from "@/lib/database";
import { ratingDevice, newRatingDevice } from "@/lib/rating-device";
import type { AccountSession } from "@/lib/account-server";

export async function anonymousInteractionDevice(request: NextRequest) {
  let device = ratingDevice(request);
  if (!authEnabled()) return device;
  const pool = getDatabasePool();
  if (!pool) throw new Error("Database unavailable");
  const result = await pool.query<{ kind: string }>("SELECT kind FROM interaction_identities WHERE id = $1", [device.deviceHash]);
  if (result.rows[0] && result.rows[0].kind !== "anonymous") device = newRatingDevice();
  await pool.query("INSERT INTO interaction_identities (id, kind) VALUES ($1, 'anonymous') ON CONFLICT DO NOTHING", [device.deviceHash]);
  return device;
}

export async function interactionDevice(request: NextRequest): Promise<ReturnType<typeof ratingDevice> & { rewardSession?: AccountSession }> {
  if (!authEnabled()) return ratingDevice(request);
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (session && !session.user.banned) {
    return { deviceHash: accountInteractionHash(session.user.id), cookieValue: "", shouldSetCookie: false, rewardSession: session };
  }
  // A revoked session becomes a guest; retired anonymous cookies cannot reveal account data.
  return anonymousInteractionDevice(request);
}
