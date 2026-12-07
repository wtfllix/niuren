import { NextRequest } from "next/server";
import { z } from "zod";
import { allowRatingWrite } from "@/lib/rating-security";
import { resolveAndFetchCinemaMetadata } from "@/lib/cinema/metadata";
import { findDuplicateCinemaClip } from "@/lib/cinema/repository";
import { handleManageError, manageReply, readManageJson, requireCinemaAdmin } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const resolveInputSchema = z.object({
  input: z.string().trim().min(1, "请先粘贴 B 站视频链接或 BV 号。").max(1000),
  excludeClipId: z.string().uuid().optional(),
}).strict();

export async function POST(request: NextRequest) {
  const auth = await requireCinemaAdmin(request);
  if (auth.response) return auth.response;

  const rateKey = `cinema-resolve:${auth.admin!.email}`;
  if (!allowRatingWrite(rateKey, 20, 60_000)) {
    return manageReply({ error: "解析操作过于频繁，请稍后再试。" }, 429);
  }

  try {
    const body = await readManageJson(request, resolveInputSchema, 4_000);
    const resolved = await resolveAndFetchCinemaMetadata(body.input);
    let duplicate = null;
    try {
      duplicate = await findDuplicateCinemaClip(
        resolved.video.platform,
        resolved.video.externalId,
        resolved.video.part,
        body.excludeClipId,
      );
    } catch {
      // Do not fail resolution if duplicate lookup has transient DB error; DB unique index guards save.
    }

    return manageReply({
      ...resolved,
      duplicate,
    });
  } catch (error) {
    return handleManageError(error, "链接解析失败，请核对链接或手动粘贴标准 BV 链接。");
  }
}
