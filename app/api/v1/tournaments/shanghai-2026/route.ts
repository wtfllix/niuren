import { NextRequest, NextResponse } from "next/server";
import { getPublicTournament, PredictionError } from "@/lib/shanghai-prediction-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    return NextResponse.json(await getPublicTournament("shanghai-2026", request.headers), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    const status = error instanceof PredictionError ? error.status : 503;
    const message = error instanceof PredictionError ? error.message : "预测服务暂时无法读取。";
    return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "private, no-store" } });
  }
}
