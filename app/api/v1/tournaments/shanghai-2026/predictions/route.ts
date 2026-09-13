import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAccount, AccountError } from "@/lib/account-server";
import { validRatingOrigin } from "@/lib/rating-security";
import { PredictionError, saveGroupPrediction } from "@/lib/shanghai-prediction-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const id = z.string().min(1).max(100).regex(/^[a-z0-9-]+$/);
const schema = z.object({ groupId: id, undefeatedTeamId: id, qualifiedTeamId: id }).strict();
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(request: NextRequest) {
  try {
    const session = await requireAccount(request.headers);
    if (!validRatingOrigin(request)) return reply({ error: "请求来源无效。" }, 403);
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return reply({ error: "请求格式无效。" }, 415);
    if (Number(request.headers.get("content-length") || 0) > 2048) return reply({ error: "请求过大。" }, 413);
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 2048) return reply({ error: "请求过大。" }, 413);
    const { prediction, newHonors } = await saveGroupPrediction("shanghai-2026", session, schema.parse(JSON.parse(raw)));
    return reply({ prediction, message: `${prediction.groupId.at(-1)?.toUpperCase()} 组预测已保存`, newHonors });
  } catch (error) {
    if (error instanceof PredictionError) return reply({ error: error.message, code: error.code }, error.status);
    if (error instanceof AccountError) return reply({ error: error.message }, error.status);
    if (error instanceof z.ZodError || error instanceof SyntaxError) return reply({ error: "预测内容无效。" }, 400);
    return reply({ error: "预测暂时无法保存，请稍后重试。" }, 503);
  }
}
