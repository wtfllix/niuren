import { NextRequest, NextResponse } from "next/server";
import { getCommentAdminIdentity } from "@/lib/comment-admin";
import { validRatingOrigin } from "@/lib/rating-security";
import { AnnouncementImageError, MAX_ANNOUNCEMENT_IMAGE_BYTES, uploadAnnouncementImage } from "@/lib/announcement-images";

export const runtime = "nodejs";
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

async function uploadForm(request: NextRequest) {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.startsWith("multipart/form-data;")) throw new AnnouncementImageError("请使用图片文件上传。", 415);
  const limit = MAX_ANNOUNCEMENT_IMAGE_BYTES + 16384;
  if (Number(request.headers.get("content-length") || 0) > limit) throw new AnnouncementImageError("上传图片过大。", 413);
  if (!request.body) throw new AnnouncementImageError("请选择图片。");
  // Bound actual bytes even when Content-Length is missing or incorrect.
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new AnnouncementImageError("上传图片过大。", 413);
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  try {
    return await new Response(Buffer.concat(chunks), { headers: { "Content-Type": contentType } }).formData();
  } catch { throw new AnnouncementImageError("上传内容无效，请重新选择图片。"); }
}

export async function POST(request: NextRequest) {
  if (!await getCommentAdminIdentity(request.headers)) return reply({ error: "没有管理权限。" }, 401);
  if (!validRatingOrigin(request)) return reply({ error: "请求来源无效。" }, 403);
  try {
    const form = await uploadForm(request);
    const file = form.get("file");
    if (!(file instanceof File)) throw new AnnouncementImageError("请选择图片。");
    return reply(await uploadAnnouncementImage(file));
  } catch (error) {
    if (error instanceof AnnouncementImageError) return reply({ error: error.message }, error.status);
    return reply({ error: "图片上传失败，请稍后重试。" }, 503);
  }
}
