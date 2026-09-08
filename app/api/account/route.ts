import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authEnabled } from "@/lib/auth-config";
import { getAuth } from "@/lib/auth";
import { AuthLimitError, consumeAuthLimits } from "@/lib/auth-limits";
import { acknowledgePublicNumber, accountItems, accountProfile, accountSections, accountSession, AccountError, deleteAccount, deleteAccountContent, mergeAnonymousData, pendingImports, requireAccount, revokeSessions, type AccountSection } from "@/lib/account-server";
import { newRatingDevice, attachRatingCookie } from "@/lib/rating-device";
import { ratingRequestIp, validRatingOrigin } from "@/lib/rating-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const sectionSchema = z.enum(Object.keys(accountSections) as [AccountSection, ...AccountSection[]]);
const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("merge"), source: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
  z.object({ action: z.literal("acknowledge-number") }).strict(),
  z.object({ action: z.literal("delete-content"), section: sectionSchema, id: z.string().regex(/^[1-9]\d{0,17}$/) }).strict(),
  z.object({ action: z.literal("sign-out"), all: z.boolean() }).strict(),
  z.object({ action: z.literal("delete-account"), otp: z.string().regex(/^\d{6}$/) }).strict(),
]);

function failure(error: unknown) {
  if (error instanceof AuthLimitError) return NextResponse.json({ error: error.message }, { status: 429, headers: { "Cache-Control": "private, no-store", "Retry-After": String(error.retryAfter) } });
  if (error instanceof AccountError) return reply({ error: error.message }, error.status);
  if (error instanceof z.ZodError || error instanceof SyntaxError) return reply({ error: "请求内容无效。" }, 400);
  return reply({ error: "账号服务暂时不可用，请稍后重试。" }, 503);
}

export async function GET(request: NextRequest) {
  try {
    if (!authEnabled()) return reply({ enabled: false, user: null });
    const session = await accountSession(request.headers);
    if (!session) return reply({ enabled: true, user: null });
    const section = request.nextUrl.searchParams.get("section");
    if (section) {
      const page = z.coerce.number().int().min(0).max(10000).parse(request.nextUrl.searchParams.get("page") || 0);
      return reply(await accountItems(session.user.id, sectionSchema.parse(section), page));
    }
    const [profile, pending] = await Promise.all([accountProfile(session.user.id), pendingImports(session.user.id)]);
    return reply({
      enabled: true,
      user: { id: session.user.id, email: session.user.email, publicNumber: profile.publicNumber },
      revealNumber: profile.revealNumber,
      pending,
    });
  } catch (error) { return failure(error); }
}

export async function POST(request: NextRequest) {
  if (!validRatingOrigin(request)) return reply({ error: "请求来源无效。" }, 403);
  if (!request.headers.get("content-type")?.startsWith("application/json")) return reply({ error: "请求格式无效。" }, 415);
  try {
    const session = await requireAccount(request.headers);
    if (Number(request.headers.get("content-length") || 0) > 2048) return reply({ error: "请求过大。" }, 413);
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 2048) return reply({ error: "请求过大。" }, 413);
    const body = actionSchema.parse(JSON.parse(raw));
    if (body.action === "merge") return reply(await mergeAnonymousData(session, body.source));
    if (body.action === "acknowledge-number") return reply(await acknowledgePublicNumber(session));
    if (body.action === "delete-content") return reply(await deleteAccountContent(session, body.section, body.id));
    if (body.action === "sign-out") return attachRatingCookie(reply(await revokeSessions(session, body.all)), newRatingDevice());
    await consumeAuthLimits(session.user.email, ratingRequestIp(request), false);
    try {
      // Reuse the library's atomic OTP verification; the temporary session is deleted with the account.
      await getAuth().api.signInEmailOTP({ body: { email: session.user.email, otp: body.otp } });
    } catch { return reply({ error: "验证码无效或已过期。" }, 400); }
    return attachRatingCookie(reply(await deleteAccount(session)), newRatingDevice());
  } catch (error) { return failure(error); }
}
