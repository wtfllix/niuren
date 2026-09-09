import { NextRequest, NextResponse } from "next/server";
import { AccountError, requireAccount } from "@/lib/account-server";
import { getMyPredictions, PredictionError } from "@/lib/shanghai-prediction-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: NextRequest) {
  try {
    const session = await requireAccount(request.headers);
    return reply(await getMyPredictions("shanghai-2026", session));
  } catch (error) {
    if (error instanceof PredictionError) return reply({ error: error.message, code: error.code }, error.status);
    if (error instanceof AccountError) return reply({ error: error.message }, error.status);
    return reply({ error: "竞猜暂时无法读取。" }, 503);
  }
}
