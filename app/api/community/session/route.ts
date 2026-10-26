import { getDatabasePool } from "@/lib/database";
import { authorizedCommunityBackend, communityConfig } from "@/lib/community-sso";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  const config = communityConfig();
  if (!config || !authorizedCommunityBackend(request.headers.get("authorization"), config.secret)) {
    return Response.json({ active: false }, { status: 401, headers });
  }
  if (Number(request.headers.get("content-length")) > 2048) return new Response(null, { status: 413, headers });
  let body;
  try { body = await request.json(); } catch { return new Response(null, { status: 400, headers }); }
  if (!body || typeof body.userId !== "string" || typeof body.sessionId !== "string" || body.userId.length > 128 || body.sessionId.length > 128) {
    return new Response(null, { status: 400, headers });
  }
  const pool = getDatabasePool();
  if (!pool || process.env.AUTH_ENABLED !== "true") return Response.json({ active: false }, { status: 503, headers });
  const result = await pool.query<{ expiresAt: Date }>(
    `SELECT session."expiresAt" FROM auth_sessions session JOIN auth_users account ON account.id=session."userId"
     WHERE session.id=$1 AND account.id=$2 AND NOT account.banned AND session."expiresAt">NOW()`,
    [body.sessionId, body.userId],
  );
  return Response.json({ active: result.rowCount === 1, expiresAt: result.rows[0]?.expiresAt.toISOString() }, { headers });
}
