import { NextRequest } from "next/server";
import { z } from "zod";
import { reviewCinemaSubmission } from "@/lib/cinema/repository";
import { handleManageError, manageReply, readManageJson, requireCinemaAdmin } from "../../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const idSchema = z.string().uuid("无效的投稿 ID。");
const reviewSchema = z.object({
  status: z.enum(["reviewed", "rejected"]),
}).strict();

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireCinemaAdmin(request);
  if (auth.response) return auth.response;
  try {
    const { id } = await context.params;
    const body = await readManageJson(request, reviewSchema, 2_000);
    const submission = await reviewCinemaSubmission(
      idSchema.parse(id),
      body.status,
      auth.admin!.email,
    );
    return manageReply({ submission });
  } catch (error) {
    return handleManageError(error, "投稿状态更新失败。");
  }
}
