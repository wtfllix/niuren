import { NextRequest } from "next/server";
import { listManageCinemaSubmissions } from "@/lib/cinema/repository";
import type { CinemaSubmissionStatus } from "@/lib/cinema/types";
import { handleManageError, manageReply, requireCinemaAdmin } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const validStatuses = new Set<CinemaSubmissionStatus | "all">(["pending", "reviewed", "rejected", "all"]);

export async function GET(request: NextRequest) {
  const auth = await requireCinemaAdmin(request);
  if (auth.response) return auth.response;
  try {
    const rawStatus = request.nextUrl.searchParams.get("status") ?? "pending";
    const status = validStatuses.has(rawStatus as CinemaSubmissionStatus | "all")
      ? (rawStatus as CinemaSubmissionStatus | "all")
      : "pending";
    const items = await listManageCinemaSubmissions({ status });
    return manageReply({ items, status });
  } catch (error) {
    return handleManageError(error, "投稿列表读取失败。");
  }
}
