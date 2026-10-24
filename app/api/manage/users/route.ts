import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCommentAdminIdentity } from "@/lib/comment-admin";
import { getDatabasePool } from "@/lib/database";
import { authEnabled } from "@/lib/auth-config";
import { AccountError, setAccountBan } from "@/lib/account-server";
import { validRatingOrigin } from "@/lib/rating-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: NextRequest) {
  if (!await getCommentAdminIdentity(request.headers)) return reply({ error: "没有管理权限。" }, 401);
  if (!authEnabled()) return reply({ users: [], hasMore: false });
  try {
    const query = z.string().max(254).parse(request.nextUrl.searchParams.get("q") || "");
    const page = z.coerce.number().int().min(0).max(10000).parse(request.nextUrl.searchParams.get("page") || 0);
    const result = await getDatabasePool()!.query(
      `SELECT id,email,role,banned,"createdAt",public_number AS "publicNumber" FROM auth_users
       WHERE $1='' OR POSITION(LOWER($1) IN email)>0 OR id=$1 OR public_number::text=$1
       ORDER BY "createdAt" DESC,id LIMIT 51 OFFSET $2`, [query, page * 50],
    );
    return reply({ users: result.rows.slice(0, 50), hasMore: result.rows.length > 50 });
  } catch { return reply({ error: "用户列表暂时无法读取。" }, 400); }
}

export async function POST(request: NextRequest) {
  const admin = await getCommentAdminIdentity(request.headers);
  if (!admin) return reply({ error: "没有管理权限。" }, 401);
  if (!authEnabled()) return reply({ error: "账号功能未启用。" }, 503);
  if (!validRatingOrigin(request)) return reply({ error: "请求来源无效。" }, 403);
  if (!request.headers.get("content-type")?.startsWith("application/json")) return reply({ error: "请求格式无效。" }, 415);
  try {
    if (Number(request.headers.get("content-length") || 0) > 1024) return reply({ error: "请求过大。" }, 413);
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 1024) return reply({ error: "请求过大。" }, 413);
    const body = z.object({ id: z.string().regex(/^[a-f0-9]{64}$/), banned: z.boolean() }).strict().parse(JSON.parse(raw));
    return reply(await setAccountBan(body.id, body.banned, admin.email));
  } catch (error) { return reply({ error: error instanceof AccountError ? error.message : "账号状态更新失败。" }, error instanceof AccountError ? error.status : 400); }
}
