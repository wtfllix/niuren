import { NextRequest } from "next/server";
import { z } from "zod";
import { validRatingOrigin } from "@/lib/rating-security";
import { deleteCinemaClip, updateCinemaClip } from "@/lib/cinema/repository";
import { parseDurationInput } from "@/lib/cinema/types";
import { cinemaClipBodySchema, handleManageError, manageReply, readManageJson, requireCinemaAdmin } from "../../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const idSchema = z.string().uuid("无效的切片 ID。");

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireCinemaAdmin(request);
  if (auth.response) return auth.response;

  try {
    const { id } = await context.params;
    const validId = idSchema.parse(id);
    const body = await readManageJson(request, cinemaClipBodySchema);
    const durationSeconds = parseDurationInput(body.duration);
    const clip = await updateCinemaClip(validId, {
      gameId: body.gameId,
      sourceUrl: body.sourceUrl,
      title: body.title,
      coverUrl: body.coverUrl,
      author: body.author,
      durationSeconds,
      liveDate: body.liveDate,
      sourcePublishedAt: body.sourcePublishedAt,
      description: body.description,
      status: body.status,
    });
    return manageReply({ clip });
  } catch (error) {
    return handleManageError(error, "切片更新失败。");
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireCinemaAdmin(request);
  if (auth.response) return auth.response;
  if (!validRatingOrigin(request)) return manageReply({ error: "请求来源无效。" }, 403);

  try {
    const { id } = await context.params;
    const validId = idSchema.parse(id);
    await deleteCinemaClip(validId);
    return manageReply({ ok: true });
  } catch (error) {
    return handleManageError(error, "切片删除失败。");
  }
}
