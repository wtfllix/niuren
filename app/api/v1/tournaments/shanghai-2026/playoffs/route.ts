import { NextRequest, NextResponse } from "next/server";
import { getPlayoffState } from "@/lib/shanghai-playoff-server";
import { PredictionError } from "@/lib/shanghai-prediction-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    return NextResponse.json(await getPlayoffState("shanghai-2026", request.headers), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof PredictionError ? error.message : "淘汰赛预测暂时无法读取。" },
      { status: error instanceof PredictionError ? error.status : 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
