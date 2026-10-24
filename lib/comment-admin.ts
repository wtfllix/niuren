import "server-only";
import { getAuth } from "@/lib/auth";
import { authEnabled } from "@/lib/auth-config";
import { databaseConfigured, getDatabasePool } from "@/lib/database";

type CommentAdminIdentity = { email: string };

export function commentAdminConfigured() {
  if (process.env.NODE_ENV === "development") return true;
  return authEnabled() && databaseConfigured();
}

export async function getCommentAdminIdentity(headers: Headers): Promise<CommentAdminIdentity | null> {
  if (process.env.NODE_ENV === "development") return { email: "local-development" };
  if (!commentAdminConfigured()) return null;
  try {
    const session = await getAuth().api.getSession({ headers });
    if (!session) return null;
    // Read current permissions and session validity on every request. Never trust
    // a client role, a Cloudflare header, or a cached role in the session.
    const result = await getDatabasePool()!.query<{ email: string }>(
      `SELECT account.email FROM auth_users account
       JOIN auth_sessions session ON session."userId" = account.id
       WHERE account.id = $1 AND session.id = $2 AND session."expiresAt" > NOW()
         AND account.role = 'admin' AND NOT account.banned AND account."emailVerified"`,
      [session.user.id, session.session.id],
    );
    return result.rows[0] ?? null;
  } catch {
    return null;
  }
}
