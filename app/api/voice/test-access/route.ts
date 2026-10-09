import { NextRequest } from "next/server";
import { z } from "zod";
import { getDatabasePool } from "@/lib/database";
import { ratingDevice,attachRatingCookie } from "@/lib/rating-device";
import { ratingRequestIp } from "@/lib/rating-security";
import { VoiceError } from "@/lib/voice/types";
import { VoiceRateLimits } from "@/lib/voice/rate-limits";
import { voiceBody,voiceReply,voiceFailure } from "@/lib/voice/web";
import { voiceRuntimeEnabled,voiceTestRequired,voiceTestCodeMatches,attachVoiceTestCookie } from "@/lib/voice/access";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function POST(request:NextRequest) {
  const device=ratingDevice(request);
  try {
    const {accessCode}=z.object({accessCode:z.string().min(1).max(256)}).strict().parse(await voiceBody(request));
    if (!voiceRuntimeEnabled() || !voiceTestRequired()) throw new VoiceError("测试入口暂不可用。",503);
    const pool=getDatabasePool(),secret=process.env.RATING_COOKIE_SECRET ?? "";
    if (!pool || secret.length<32) throw new VoiceError("测试入口暂不可用。",503);
    await new VoiceRateLimits(pool,secret).consume("test",ratingRequestIp(request),device.deviceHash);
    if (!voiceTestCodeMatches(accessCode)) throw new VoiceError("测试口令不正确。",403);
    return attachRatingCookie(attachVoiceTestCookie(voiceReply({ok:true})),device);
  } catch (e) {return attachRatingCookie(voiceFailure(e),device);}
}
