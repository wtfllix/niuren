import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCommentAdminIdentity } from "@/lib/comment-admin";
import { validRatingOrigin } from "@/lib/rating-security";
import { SHANGHAI_PLAYOFF_MATCH_KEYS, SHANGHAI_PLAYOFF_SEED_KEYS } from "@/lib/shanghai-playoff-bracket";
import { getPlayoffAdminState, savePlayoffMatchResult, savePlayoffSeeds } from "@/lib/shanghai-playoff-server";
import {
  getTournamentAdmin,
  PredictionError,
  publishTournament,
  recalculateEventScores,
  recalculateUserEventScore,
  saveGroupResult,
  saveGroupStandings,
  saveKnockoutResults,
  savePredictionStageWindow,
  saveTournamentConfiguration,
  saveTournamentSchedule,
} from "@/lib/shanghai-prediction-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const id = z.string().min(1).max(100).regex(/^[a-z0-9-]+$/);
const action = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("configure"),
    predictionLockAt: z.iso.datetime({ offset: true }),
    groups: z.array(z.object({ groupId: id, teamIds: z.array(id).length(4) }).strict()).length(4),
  }).strict(),
  z.object({
    action: z.literal("schedule"),
    matches: z.array(z.object({
      id,
      stage: z.string().trim().min(1).max(40),
      startsAt: z.iso.datetime({ offset: true }).nullable(),
      status: z.enum(["scheduled", "live", "completed", "cancelled"]),
      teamAScore: z.number().int().min(0).max(3).nullable(),
      teamBScore: z.number().int().min(0).max(3).nullable(),
      teamAId: id.nullable(),
      teamBId: id.nullable(),
      bestOf: z.union([z.literal(1), z.literal(3), z.literal(5)]),
    }).strict()).max(128),
  }).strict(),
  z.object({ action: z.literal("publish") }).strict(),
  z.object({ action: z.literal("result"), groupId: id, undefeatedTeamId: id, secondTeamId: id }).strict(),
  z.object({ action: z.literal("standings"), groupId: id, teamIds: z.array(id).length(4) }).strict(),
  z.object({
    action: z.literal("stage-window"),
    stage: z.enum(["quarterfinal", "semifinal", "final"]),
    predictionOpenAt: z.iso.datetime({ offset: true }),
    predictionLockAt: z.iso.datetime({ offset: true }),
  }).strict(),
  z.object({
    action: z.literal("knockout-result"),
    stage: z.enum(["quarterfinal", "semifinal", "final"]),
    teamIds: z.array(id).min(1).max(4),
  }).strict(),
  z.object({
    action: z.literal("playoff-seeds"),
    seeds: z.record(z.enum(SHANGHAI_PLAYOFF_SEED_KEYS), id),
  }).strict(),
  z.object({
    action: z.literal("playoff-match-result"),
    matchKey: z.enum(SHANGHAI_PLAYOFF_MATCH_KEYS),
    winnerTeamId: id,
  }).strict(),
  z.object({ action: z.literal("recalculate"), userId: z.string().regex(/^[a-f0-9]{64}$/).optional() }).strict(),
]);
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: NextRequest) {
  if (!await getCommentAdminIdentity(request.headers)) return reply({ error: "没有管理权限。" }, 401);
  try {
    const [data, playoffs] = await Promise.all([getTournamentAdmin("shanghai-2026"), getPlayoffAdminState("shanghai-2026")]);
    return reply({ ...data, playoffs });
  }
  catch (error) { return reply({ error: error instanceof PredictionError ? error.message : "赛事配置无法读取。" }, error instanceof PredictionError ? error.status : 503); }
}

export async function POST(request: NextRequest) {
  const admin = await getCommentAdminIdentity(request.headers);
  if (!admin) return reply({ error: "没有管理权限。" }, 401);
  if (!validRatingOrigin(request)) return reply({ error: "请求来源无效。" }, 403);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return reply({ error: "请求格式无效。" }, 415);
  try {
    if (Number(request.headers.get("content-length") || 0) > 50_000) return reply({ error: "请求过大。" }, 413);
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 50_000) return reply({ error: "请求过大。" }, 413);
    const body = action.parse(JSON.parse(raw));
    if (body.action === "configure") return reply(await saveTournamentConfiguration("shanghai-2026", admin.email, body.predictionLockAt, body.groups));
    if (body.action === "schedule") return reply(await saveTournamentSchedule("shanghai-2026", admin.email, body.matches));
    if (body.action === "publish") return reply(await publishTournament("shanghai-2026", admin.email));
    if (body.action === "result") return reply(await saveGroupResult("shanghai-2026", admin.email, body));
    if (body.action === "standings") return reply(await saveGroupStandings("shanghai-2026", admin.email, body.groupId, body.teamIds));
    if (body.action === "stage-window") return reply(await savePredictionStageWindow("shanghai-2026", body.stage, body.predictionOpenAt, body.predictionLockAt));
    if (body.action === "knockout-result") return reply(await saveKnockoutResults("shanghai-2026", admin.email, body.stage, body.teamIds));
    if (body.action === "playoff-seeds") return reply(await savePlayoffSeeds("shanghai-2026", admin.email, body.seeds));
    if (body.action === "playoff-match-result") return reply(await savePlayoffMatchResult("shanghai-2026", admin.email, body));
    return reply(body.userId
      ? await recalculateUserEventScore("champions-shanghai-2026", body.userId)
      : await recalculateEventScores("champions-shanghai-2026"));
  } catch (error) {
    if (error instanceof PredictionError) return reply({ error: error.message, code: error.code }, error.status);
    if (error instanceof z.ZodError || error instanceof SyntaxError) return reply({ error: "提交内容无效。" }, 400);
    return reply({ error: "赛事配置保存失败。" }, 503);
  }
}
