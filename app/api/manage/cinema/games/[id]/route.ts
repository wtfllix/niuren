import { NextRequest } from "next/server";
import { z } from "zod";
import { validRatingOrigin } from "@/lib/rating-security";
import { deleteCinemaGame, updateCinemaGame } from "@/lib/cinema/repository";
import { cinemaGameBodySchema, handleManageError, manageReply, readManageJson, requireCinemaAdmin } from "../../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const idSchema = z.string().uuid("无效的游戏 ID。");

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireCinemaAdmin(request);
  if (auth.response) return auth.response;
  try {
    const { id } = await context.params;
    const validId = idSchema.parse(id);
    const body = await readManageJson(request, cinemaGameBodySchema);
    const game = await updateCinemaGame(validId, body);
    return manageReply({ game });
  } catch (error) {
    return handleManageError(error, "游戏更新失败。");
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
    await deleteCinemaGame(validId);
    return manageReply({ ok: true });
  } catch (error) {
    return handleManageError(error, "游戏删除失败。");
  }
}
