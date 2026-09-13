import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { AccountError, requireAccount } from "@/lib/account-server";
import { validRatingOrigin } from "@/lib/rating-security";
import { PredictionError, saveGroupPrediction } from "@/lib/shanghai-prediction-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const id = z.string().min(1).max(100).regex(/^[a-z0-9-]+$/);
const schema = z.object({ undefeatedTeamId: id, qualifiedTeamId: id }).strict();
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function PUT(request: NextRequest, context: { params: Promise<{ groupId: string }> }) {
  try {
    const session = await requireAccount(request.headers);
    if (!validRatingOrigin(request)) return reply({ error: "请求来源无效。" }, 403);
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return reply({ error: "请求格式无效。" }, 415);
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 2048) return reply({ error: "请求过大。" }, 413);
    const { groupId } = z.object({ groupId: id }).parse(await context.params);
    const { prediction, newHonors } = await saveGroupPrediction("shanghai-2026", session, { groupId, ...schema.parse(JSON.parse(raw)) });
    return reply({ prediction, newHonors });
  } catch (error) {
    if (error instanceof PredictionError) return reply({ error: error.message, code: error.code }, error.status);
    if (error instanceof AccountError) return reply({ error: error.message }, error.status);
    if (error instanceof z.ZodError || error instanceof SyntaxError) return reply({ error: "预测内容无效。" }, 400);
    return reply({ error: "预测暂时无法保存，请稍后重试。" }, 503);
  }
}
