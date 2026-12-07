import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCommentAdminIdentity } from "@/lib/comment-admin";
import { validRatingOrigin } from "@/lib/rating-security";
import { CinemaCoverError } from "@/lib/cinema/covers";
import { CinemaError } from "@/lib/cinema/repository";
import { CinemaVideoLinkError } from "@/lib/cinema/video-link";

export const cinemaGameBodySchema = z.object({
  name: z.string().trim().min(1, "请填写游戏名称。").max(80, "游戏名称不能超过 80 字。"),
  slug: z.string().trim().min(1, "请填写 slug。").max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "slug 仅支持小写字母、数字和连字符。"),
  coverUrl: z.string().trim().max(512).nullable().optional().transform((v) => (v ? v : null)),
  description: z.string().trim().max(500).nullable().optional().transform((v) => (v ? v : null)),
  sortOrder: z.number().int().min(-999_999).max(999_999).default(0),
  isVisible: z.boolean().default(true),
}).strict();

export const cinemaClipBodySchema = z.object({
  gameId: z.string().uuid("请选择所属游戏。"),
  sourceUrl: z.string().trim().min(1, "请填写 B 站视频链接或 BV 号。").max(1000),
  title: z.string().trim().min(1, "请填写视频标题。").max(160, "视频标题不能超过 160 字。"),
  coverUrl: z.string().trim().max(512).nullable().optional().transform((v) => (v ? v : null)),
  author: z.string().trim().max(80, "原作者不能超过 80 字。").optional().default(""),
  duration: z.union([z.string().max(20), z.number().int(), z.null()]).optional().default(null),
  liveDate: z.string().trim().max(20).nullable().optional().transform((v) => (v ? v : null)),
  sourcePublishedAt: z.string().trim().max(40).nullable().optional().transform((v) => (v ? v : null)),
  description: z.string().trim().max(500, "切片备注不能超过 500 字。").nullable().optional().transform((v) => (v ? v : null)),
  status: z.enum(["draft", "published", "hidden"]).default("draft"),
}).strict();

export function manageReply(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function requireCinemaAdmin(request: NextRequest) {
  const admin = await getCommentAdminIdentity(request.headers);
  if (!admin) {
    return { admin: null, response: manageReply({ error: "没有管理权限。" }, 401) };
  }
  return { admin, response: null };
}

export async function readManageJson<T>(
  request: NextRequest,
  schema: z.ZodType<T>,
  maxBytes = 16_000,
): Promise<T> {
  if (!validRatingOrigin(request)) {
    throw new CinemaError("请求来源无效。", 403);
  }
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.startsWith("application/json")) {
    throw new CinemaError("请求格式无效，需要 JSON。", 415);
  }
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > maxBytes) {
    throw new CinemaError("请求内容过大。", 413);
  }
  const raw = await request.text();
  if (Buffer.byteLength(raw) > maxBytes) {
    throw new CinemaError("请求内容过大。", 413);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new CinemaError("JSON 格式无效。", 400);
  }
  return schema.parse(parsed);
}

export function handleManageError(error: unknown, fallbackMessage: string) {
  if (error instanceof CinemaError) {
    return manageReply({ error: error.message, ...(error.details ?? {}) }, error.status);
  }
  if (error instanceof CinemaVideoLinkError) {
    return manageReply({ error: error.message }, error.status);
  }
  if (error instanceof CinemaCoverError) {
    return manageReply({ error: error.message }, error.status);
  }
  if (error instanceof z.ZodError) {
    return manageReply({ error: error.issues[0]?.message ?? "提交参数无效。" }, 400);
  }
  return manageReply({ error: fallbackMessage }, 503);
}
