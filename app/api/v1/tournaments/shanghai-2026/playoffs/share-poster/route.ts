import { NextRequest, NextResponse } from "next/server";
import { AccountError, requireAccount } from "@/lib/account-server";
import { getCachedShanghaiPlayoffPoster } from "@/lib/shanghai-playoff-poster-cache";
import { renderShanghaiPlayoffPoster } from "@/lib/shanghai-playoff-poster";
import { getMyPlayoffPosterPrediction } from "@/lib/shanghai-playoff-server";
import { PredictionError } from "@/lib/shanghai-prediction-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const privateHeaders = { "Cache-Control": "private, no-store", Vary: "Cookie" };

export async function GET(request: NextRequest) {
  const predictionId = request.nextUrl.searchParams.get("predictionId");
  if (!predictionId) return NextResponse.json({ error: "缺少 predictionId。" }, { status: 400, headers: privateHeaders });
  // Playoff picks have no public share ID or standalone prediction row. The only
  // supported identifier is the authenticated user's own prediction.
  if (predictionId !== "me") return NextResponse.json({ error: "淘汰赛预测不存在。" }, { status: 404, headers: privateHeaders });
  try {
    const session = await requireAccount(request.headers);
    const prediction = await getMyPlayoffPosterPrediction("shanghai-2026", session);
    const debug = process.env.NODE_ENV === "development" && request.nextUrl.searchParams.get("debug") === "1";
    const poster = debug
      ? await renderShanghaiPlayoffPoster(prediction.data, { debug: true })
      : await getCachedShanghaiPlayoffPoster(prediction.predictionId, prediction.updatedAt,
        () => renderShanghaiPlayoffPoster(prediction.data));
    return new NextResponse(new Uint8Array(poster), {
      headers: {
        ...privateHeaders,
        "Content-Type": "image/png",
        "Content-Disposition": 'inline; filename="shanghai-2026-playoff-prediction.png"',
      },
    });
  } catch (error) {
    if (error instanceof PredictionError || error instanceof AccountError) {
      return NextResponse.json({ error: error.message }, { status: error.status, headers: privateHeaders });
    }
    console.error("上海淘汰赛分享海报生成失败", error);
    return NextResponse.json({ error: "分享海报暂时无法生成。" }, { status: 500, headers: privateHeaders });
  }
}
