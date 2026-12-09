import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authEnabled } from "@/lib/auth-config";
import { accountInteractionHash, getAuth } from "@/lib/auth";
import { AuthLimitError, consumeAuthLimits } from "@/lib/auth-limits";
import { acknowledgePublicNumber, accountItems, accountProfile, accountSections, accountSession, AccountError, deleteAccount, deleteAccountContent, mergeAnonymousData, pendingImports, requireAccount, revokeSessions, updateAccountName, updateAccountNiuAddress, type AccountSection } from "@/lib/account-server";
import { accountDisplayNameSchema } from "@/lib/account-profile-validation";
import { buildUserHonorCollection, getUserHonorDisplay, getUserHonors, saveUserHonorDisplay } from "@/lib/account-honor-server";
import { getUserCheckinStats } from "@/lib/account-checkin-server";
import { buildResidentStatusState } from "@/lib/account-resident-status";
import { saveSelectedResidentStatus } from "@/lib/account-resident-status-server";
import { newRatingDevice, attachRatingCookie } from "@/lib/rating-device";
import { allowRatingWrite, ratingRequestIp, validRatingOrigin } from "@/lib/rating-security";
import { getEventStickerProgress } from "@/lib/event-sticker-server";
import { MAX_CUSTOM_QUICK_LINKS } from "@/lib/home-quick-links";
import { getUserHomeQuickLinks, saveUserHomeQuickLinks } from "@/lib/home-quick-links-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const sectionSchema = z.enum(Object.keys(accountSections) as [AccountSection, ...AccountSection[]]);
const honorDisplaySchema = z.array(z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/, "荣誉 ID 格式无效。")).max(8, "最多展示 8 个牛棚荣誉。").superRefine((ids, context) => {
  if (new Set(ids).size !== ids.length) context.addIssue({ code: "custom", message: "展示荣誉不能重复。" });
});
const quickLinksSchema = z.array(z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/, "快捷入口 ID 格式无效。")).max(MAX_CUSTOM_QUICK_LINKS, `最多配置 ${MAX_CUSTOM_QUICK_LINKS} 个快捷入口。`).superRefine((ids, context) => {
  if (new Set(ids).size !== ids.length) context.addIssue({ code: "custom", message: "快捷入口不能重复。" });
});
const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("merge"), source: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
  z.object({ action: z.literal("acknowledge-number") }).strict(),
  z.object({ action: z.literal("delete-content"), section: sectionSchema, id: z.string().regex(/^[1-9]\d{0,17}$/) }).strict(),
  z.object({ action: z.literal("sign-out"), all: z.boolean() }).strict(),
  z.object({ action: z.literal("delete-account"), otp: z.string().regex(/^\d{6}$/) }).strict(),
  z.object({ action: z.literal("update-name"), name: accountDisplayNameSchema }).strict(),
  z.object({ action: z.literal("update-niu-address"), niuAddress: z.string().trim().min(1).max(40) }).strict(),
  z.object({ action: z.literal("update-honor-display"), honorIds: honorDisplaySchema }).strict(),
  z.object({ action: z.literal("update-quick-links"), quickLinkIds: quickLinksSchema }).strict(),
  z.object({ action: z.literal("update-resident-status"), selectedResidentStatusId: z.string().max(64).nullable() }).strict(),
]);

function failure(error: unknown) {
  if (error instanceof AuthLimitError) return NextResponse.json({ error: error.message }, { status: 429, headers: { "Cache-Control": "private, no-store", "Retry-After": String(error.retryAfter) } });
  if (error instanceof AccountError) return reply({ error: error.message }, error.status);
  if (error instanceof z.ZodError) return reply({ error: error.issues[0]?.message || "请求内容无效。" }, 400);
  if (error instanceof SyntaxError) return reply({ error: "请求内容无效。" }, 400);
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
    const [profile, pending, ownedHonors, displayedHonors, checkin, eventProgress, quickLinks] = await Promise.all([
      accountProfile(session.user.id),
      pendingImports(session.user.id),
      getUserHonors(session.user.id),
      getUserHonorDisplay(session.user.id),
      getUserCheckinStats(session.user.id),
      getEventStickerProgress(accountInteractionHash(session.user.id)),
      getUserHomeQuickLinks(session.user.id),
    ]);
    return reply({
      enabled: true,
      user: { id: session.user.id, role: profile.role, name: profile.name, email: session.user.email, publicNumber: profile.publicNumber, joinedAt: session.user.createdAt, avatarUrl: session.user.image || undefined, niuAddress: profile.niuAddress, locationProvince: profile.locationProvince, locationCity: profile.locationCity, locationUpdatedAt: profile.locationUpdatedAt },
      revealNumber: profile.revealNumber,
      pending,
      honors: { owned: ownedHonors, display: displayedHonors, collection: buildUserHonorCollection(ownedHonors, checkin.totalDays, undefined, eventProgress) },
      residentStatus: buildResidentStatusState(checkin.totalDays, profile.selectedResidentStatusId),
      quickLinks,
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
    if (body.action === "update-name") {
      if (!allowRatingWrite(`account-name:${session.user.id}`, 10, 60 * 60_000)) return reply({ error: "昵称修改过于频繁，请稍后再试。" }, 429);
      const updated = await updateAccountName(session, body.name);
      return reply({ ok: true, name: updated.name });
    }
    if (body.action === "update-niu-address") {
      if (!allowRatingWrite(`account-niu-address:${session.user.id}`, 30, 60 * 60_000)) return reply({ error: "住址修改过于频繁，请稍后再试。" }, 429);
      return reply({ ok: true, ...await updateAccountNiuAddress(session, body.niuAddress) });
    }
    if (body.action === "update-honor-display") {
      if (!allowRatingWrite(`account-honor-display:${session.user.id}`, 30, 60 * 60_000)) return reply({ error: "荣誉展示修改过于频繁，请稍后再试。" }, 429);
      return reply({ ok: true, honorIds: await saveUserHonorDisplay(session, body.honorIds) });
    }
    if (body.action === "update-quick-links") {
      if (!allowRatingWrite(`account-quick-links:${session.user.id}`, 30, 60 * 60_000)) return reply({ error: "快捷入口修改过于频繁，请稍后再试。" }, 429);
      return reply({ ok: true, quickLinks: await saveUserHomeQuickLinks(session, body.quickLinkIds) });
    }
    if (body.action === "update-resident-status") {
      if (!allowRatingWrite(`account-resident-status:${session.user.id}`, 30, 60 * 60_000)) return reply({ error: "居民身份修改过于频繁，请稍后再试。" }, 429);
      return reply({ ok: true, residentStatus: await saveSelectedResidentStatus(session, body.selectedResidentStatusId) });
    }
    await consumeAuthLimits(session.user.email, ratingRequestIp(request), false);
    try {
      // Reuse the library's atomic OTP verification; the temporary session is deleted with the account.
      await getAuth().api.signInEmailOTP({ body: { email: session.user.email, otp: body.otp } });
    } catch { return reply({ error: "验证码无效或已过期。" }, 400); }
    return attachRatingCookie(reply(await deleteAccount(session)), newRatingDevice());
  } catch (error) { return failure(error); }
}
