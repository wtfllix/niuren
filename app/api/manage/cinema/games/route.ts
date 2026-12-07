import { NextRequest } from "next/server";
import { createCinemaGame, listManageCinemaGames } from "@/lib/cinema/repository";
import { cinemaGameBodySchema, handleManageError, manageReply, readManageJson, requireCinemaAdmin } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireCinemaAdmin(request);
  if (auth.response) return auth.response;
  try {
    const games = await listManageCinemaGames();
    return manageReply({ games });
  } catch (error) {
    return handleManageError(error, "游戏列表读取失败。");
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireCinemaAdmin(request);
  if (auth.response) return auth.response;
  try {
    const body = await readManageJson(request, cinemaGameBodySchema);
    const game = await createCinemaGame(body);
    return manageReply({ game }, 201);
  } catch (error) {
    return handleManageError(error, "游戏创建失败。");
  }
}
