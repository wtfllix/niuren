import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authEnabled } from "@/lib/auth-config";
import { authRequestIdentity, getAuth } from "@/lib/auth";
import { AuthLimitError, consumeAuthLimits } from "@/lib/auth-limits";
import { anonymousInteractionDevice } from "@/lib/interaction-device";
import { attachRatingCookie, newRatingDevice } from "@/lib/rating-device";
import { getDatabasePool } from "@/lib/database";
import { ratingRequestIp, validRatingOrigin } from "@/lib/rating-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const emailSchema = z.string().trim().email().max(254).transform((value) => value.toLowerCase());

export async function POST(request: NextRequest, context: { params: Promise<{ all: string[] }> }) {
  if (!authEnabled()) return NextResponse.json({ error: "邮箱登录尚未开放。" }, { status: 503 });
  if (!validRatingOrigin(request)) return NextResponse.json({ error: "请求来源无效。" }, { status: 403 });
  const path = (await context.params).all.join("/");
  if (!["email-otp/send-verification-otp", "sign-in/email-otp", "sign-out"].includes(path)) {
    return NextResponse.json({ error: "此操作未开放。" }, { status: 404 });
  }
  try {
    if (!request.headers.get("content-type")?.startsWith("application/json")) return NextResponse.json({ error: "请求格式无效。" }, { status: 415 });
    if (Number(request.headers.get("content-length") || 0) > 2048) return NextResponse.json({ error: "请求过大。" }, { status: 413 });
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 2048) return NextResponse.json({ error: "请求过大。" }, { status: 413 });
    const sending = path === "email-otp/send-verification-otp";
    const signingOut = path === "sign-out";
    const body = signingOut ? z.object({}).strict().parse(JSON.parse(raw)) : sending
      ? z.object({ email: emailSchema, type: z.literal("sign-in") }).strict().parse(JSON.parse(raw))
      : z.object({ email: emailSchema, otp: z.string().regex(/^\d{6}$/) }).strict().parse(JSON.parse(raw));
    if ("email" in body) await consumeAuthLimits(body.email, ratingRequestIp(request), sending);
    const device = await anonymousInteractionDevice(request);
    const forwardedHeaders = new Headers(request.headers);
    forwardedHeaders.delete("content-length");
    const response = await authRequestIdentity.run({ anonymousHash: device.deviceHash }, () => getAuth().handler(new Request(request.url, {
      method: "POST", headers: forwardedHeaders, body: JSON.stringify(body),
    })));
    if (response.ok && path === "sign-in/email-otp") {
      const data = await response.clone().json();
      await getDatabasePool()!.query(
        `INSERT INTO auth_pending_imports (user_id, anonymous_hash)
         SELECT $1, id FROM interaction_identities WHERE id = $2 AND kind = 'anonymous'
         ON CONFLICT DO NOTHING`, [data.user.id, device.deviceHash],
      );
    }
    const output = new NextResponse(response.body, { status: response.status, headers: response.headers });
    output.headers.set("Cache-Control", "private, no-store");
    return attachRatingCookie(output, response.ok && signingOut ? newRatingDevice() : device);
  } catch (error) {
    if (error instanceof AuthLimitError) return NextResponse.json({ error: error.message }, { status: 429, headers: { "Retry-After": String(error.retryAfter) } });
    if (error instanceof z.ZodError || error instanceof SyntaxError) return NextResponse.json({ error: "请检查邮箱和验证码。" }, { status: 400 });
    return NextResponse.json({ error: "登录服务暂时不可用，请稍后重试。" }, { status: 503 });
  }
}
