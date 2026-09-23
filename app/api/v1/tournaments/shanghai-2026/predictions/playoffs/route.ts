import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { AccountError, requireAccount } from "@/lib/account-server";
import { validRatingOrigin } from "@/lib/rating-security";
import { SHANGHAI_PLAYOFF_MATCH_KEYS, type PlayoffPicks } from "@/lib/shanghai-playoff-bracket";
import { savePlayoffBracket } from "@/lib/shanghai-playoff-server";
import { PredictionError } from "@/lib/shanghai-prediction-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const id = z.string().min(1).max(100).regex(/^[a-z0-9-]+$/);
const schema = z.object({ picks: z.record(z.enum(SHANGHAI_PLAYOFF_MATCH_KEYS), id) }).strict();
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function PUT(request: NextRequest) {
  try {
    const session = await requireAccount(request.headers);
    if (!validRatingOrigin(request)) return reply({ error: "请求来源无效。" }, 403);
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return reply({ error: "请求格式无效。" }, 415);
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 4096) return reply({ error: "请求过大。" }, 413);
    const parsed = schema.parse(JSON.parse(raw));
    return reply(await savePlayoffBracket("shanghai-2026", session, parsed.picks as PlayoffPicks));
  } catch (error) {
    if (error instanceof PredictionError) return reply({ error: error.message, code: error.code }, error.status);
    if (error instanceof AccountError) return reply({ error: error.message }, error.status);
    if (error instanceof z.ZodError || error instanceof SyntaxError) return reply({ error: "淘汰赛预测内容无效。" }, 400);
    return reply({ error: "淘汰赛预测暂时无法保存，请稍后重试。" }, 503);
  }
}
