import { NextResponse } from "next/server";
import { getPlayoffPredictionStats } from "@/lib/shanghai-playoff-server";
import { PredictionError } from "@/lib/shanghai-prediction-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await getPlayoffPredictionStats("shanghai-2026"), {
      headers: { "Cache-Control": "public, max-age=0, s-maxage=30" },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof PredictionError ? error.message : "预测统计暂时无法读取。" },
      { status: error instanceof PredictionError ? error.status : 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
