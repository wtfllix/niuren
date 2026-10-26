import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { accountSession } from "@/lib/account-server";
import { MergeCalfScoreError, submitMergeCalfScore } from "@/lib/merge-calf/score-server";
import { MERGE_CALF_MAX_FRAMES, MERGE_CALF_SUBMIT_LIMIT, validateMergeCalfRun, type MergeCalfRun } from "@/lib/merge-calf/core/score";
import { COMBO_STATS_BINS } from "@/lib/merge-calf/core/combo";
import { allowRatingWrite, validRatingOrigin } from "@/lib/rating-security";
import { PROFILES } from "@/lib/merge-calf/core/profiles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reply = (data: unknown, status = 200, headers: Record<string, string> = {}) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store", ...headers } });
const profileIds = Object.keys(PROFILES) as MergeCalfRun["profile"][];

const runSchema = z.object({
  runId: z.uuidv4(),
  drops: z.number().int().min(1).max(54_001),
  cleared: z.array(z.number().int().nonnegative().max(54_001)).length(12),
  clearUses: z.number().int().nonnegative().max(4),
  score: z.number().int().nonnegative().max(1_000_000),
  highestLevel: z.number().int().min(1).max(11),
  frames: z.number().int().nonnegative().max(MERGE_CALF_MAX_FRAMES),
  merges: z.array(z.number().int().nonnegative().max(4000)).length(12),
  clearGain: z.number().int().nonnegative().max(100_000),
  spent: z.number().int().nonnegative().max(300),
  comboHits: z.array(z.number().int().nonnegative()).length(COMBO_STATS_BINS).optional(),
  seed: z.string().min(1).max(128),
  profile: z.enum(profileIds as [MergeCalfRun["profile"], ...MergeCalfRun["profile"][]]),
  ruleVersion: z.string().min(1).max(64),
}).strict();

export async function POST(request: NextRequest) {
  if (!validRatingOrigin(request)) return reply({ error: "请求来源无效。" }, 403);
  // Account cookies are the only identity that may rank, so a session is required before any parsing.
  try {
    const session = await accountSession(request.headers);
    if (!session) return reply({ error: "登录后才会上榜。" }, 401);
    if (request.headers.get("x-merge-calf-account") !== session.user.id) {
      return reply({ error: "登录账号已变化，请刷新榜单后使用原账号补传。", field: "account" }, 409);
    }
    if (!allowRatingWrite(`merge-calf:${session.user.id}`, MERGE_CALF_SUBMIT_LIMIT, 60_000)) {
      return reply({ error: "提交太频繁，请稍后再试。" }, 429, { "Retry-After": "60" });
    }
    const run = runSchema.parse(await request.json());
    const check = validateMergeCalfRun(run);
    if (!check.ok) return reply({ error: check.message, field: check.field }, 422);
    const result = await submitMergeCalfScore(session, run);
    return reply({ enabled: true, saved: true, ...result });
  } catch (error) {
    if (error instanceof z.ZodError) return reply({ error: "成绩数据无效。" }, 400);
    if (error instanceof SyntaxError) return reply({ error: "请求内容无效。" }, 400);
    if (error instanceof MergeCalfScoreError) return reply({ error: error.message }, error.status, error.status === 429 ? { "Retry-After": "60" } : {});
    return reply({ error: "成绩提交失败，请稍后重试。" }, 503);
  }
}
