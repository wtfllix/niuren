import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { AnnouncementError, isValidAnnouncementImageUrl, listAnnouncements, saveAnnouncement } from "@/lib/announcement-server";
import { getCommentAdminIdentity } from "@/lib/comment-admin";
import { validRatingOrigin } from "@/lib/rating-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const inputSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(120),
  content: z.string().trim().min(1).max(5000),
  imageUrl: z.string().trim().max(512).nullable(),
  imageAlt: z.string().trim().max(300).nullable(),
  version: z.number().int().positive().max(1_000_000),
  startsAt: z.string().datetime({ offset: true }).nullable(),
  endsAt: z.string().datetime({ offset: true }).nullable(),
  isActive: z.boolean(),
}).strict().superRefine((value, context) => {
  if (value.startsAt && value.endsAt && new Date(value.endsAt) <= new Date(value.startsAt)) context.addIssue({ code: "custom", message: "结束时间必须晚于开始时间。" });
  if (!isValidAnnouncementImageUrl(value.imageUrl)) context.addIssue({ code: "custom", path: ["imageUrl"], message: "图片必须位于 /images/announcements/，并使用常见图片格式。" });
  if (value.imageUrl && !value.imageAlt) context.addIssue({ code: "custom", path: ["imageAlt"], message: "配置图片时必须填写图片说明。" });
});

export async function GET(request: NextRequest) {
  if (!await getCommentAdminIdentity(request.headers)) return reply({ error: "没有管理权限。" }, 401);
  try { return reply({ announcements: await listAnnouncements() }); }
  catch { return reply({ error: "公告列表暂时无法读取。" }, 503); }
}

export async function POST(request: NextRequest) {
  if (!await getCommentAdminIdentity(request.headers)) return reply({ error: "没有管理权限。" }, 401);
  if (!validRatingOrigin(request)) return reply({ error: "请求来源无效。" }, 403);
  if (!request.headers.get("content-type")?.startsWith("application/json")) return reply({ error: "请求格式无效。" }, 415);
  try {
    if (Number(request.headers.get("content-length") || 0) > 12_000) return reply({ error: "请求过大。" }, 413);
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 12_000) return reply({ error: "请求过大。" }, 413);
    return reply({ announcement: await saveAnnouncement(inputSchema.parse(JSON.parse(raw))) });
  } catch (error) {
    if (error instanceof AnnouncementError) return reply({ error: error.message }, error.status);
    if (error instanceof z.ZodError || error instanceof SyntaxError) return reply({ error: error instanceof z.ZodError ? error.issues[0]?.message : "请求内容无效。" }, 400);
    return reply({ error: "公告保存失败。" }, 503);
  }
}
