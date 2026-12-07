import { NextRequest } from "next/server";
import { z } from "zod";
import { createCinemaClip, listManageCinemaClips } from "@/lib/cinema/repository";
import { parseDurationInput, type CinemaClipSort, type CinemaClipStatus } from "@/lib/cinema/types";
import { cinemaClipBodySchema, handleManageError, manageReply, readManageJson, requireCinemaAdmin } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const validSorts = new Set<CinemaClipSort>(["latest", "oldest", "live_date", "source_published"]);
const validStatuses = new Set<CinemaClipStatus | "all">(["all", "draft", "published", "hidden"]);

export async function GET(request: NextRequest) {
  const auth = await requireCinemaAdmin(request);
  if (auth.response) return auth.response;

  try {
    const params = request.nextUrl.searchParams;
    const rawGameId = params.get("gameId")?.trim() || undefined;
    const gameId = rawGameId && z.string().uuid().safeParse(rawGameId).success ? rawGameId : undefined;
    const rawStatus = params.get("status") ?? "all";
    const status = validStatuses.has(rawStatus as CinemaClipStatus | "all")
      ? (rawStatus as CinemaClipStatus | "all")
      : "all";
    const rawSort = params.get("sort") ?? "latest";
    const sort = validSorts.has(rawSort as CinemaClipSort) ? (rawSort as CinemaClipSort) : "latest";
    const query = params.get("q")?.trim().slice(0, 100) || undefined;
    const page = Number(params.get("page") ?? 1);

    const result = await listManageCinemaClips({
      gameId,
      status,
      query,
      sort,
      page: Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1,
    });
    return manageReply(result);
  } catch (error) {
    return handleManageError(error, "切片列表读取失败。");
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireCinemaAdmin(request);
  if (auth.response) return auth.response;

  try {
    const body = await readManageJson(request, cinemaClipBodySchema);
    const durationSeconds = parseDurationInput(body.duration);
    const clip = await createCinemaClip({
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
    return manageReply({ clip }, 201);
  } catch (error) {
    return handleManageError(error, "切片保存失败。");
  }
}
