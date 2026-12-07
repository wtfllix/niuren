import { NextRequest } from "next/server";
import { validRatingOrigin } from "@/lib/rating-security";
import { CinemaCoverError, MAX_CINEMA_COVER_BYTES, uploadCinemaCoverFile } from "@/lib/cinema/covers";
import { handleManageError, manageReply, requireCinemaAdmin } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function readUploadForm(request: NextRequest) {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.startsWith("multipart/form-data;")) {
    throw new CinemaCoverError("请使用图片文件上传。", 415);
  }
  const limit = MAX_CINEMA_COVER_BYTES + 16_384;
  if (Number(request.headers.get("content-length") || 0) > limit) {
    throw new CinemaCoverError("上传封面图片过大。", 413);
  }
  if (!request.body) throw new CinemaCoverError("请选择封面图片。", 400);

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel().catch(() => {});
        throw new CinemaCoverError("上传封面图片过大。", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  try {
    return await new Response(Buffer.concat(chunks), {
      headers: { "Content-Type": contentType },
    }).formData();
  } catch {
    throw new CinemaCoverError("上传内容无效，请重新选择图片。", 400);
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireCinemaAdmin(request);
  if (auth.response) return auth.response;
  if (!validRatingOrigin(request)) return manageReply({ error: "请求来源无效。" }, 403);

  try {
    const form = await readUploadForm(request);
    const file = form.get("file");
    if (!(file instanceof File)) throw new CinemaCoverError("请选择封面图片。", 400);
    const stored = await uploadCinemaCoverFile(file);
    return manageReply(stored, 200);
  } catch (error) {
    return handleManageError(error, "封面上传失败，请稍后重试。");
  }
}
