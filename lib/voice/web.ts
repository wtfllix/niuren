import "server-only";
import { NextRequest,NextResponse } from "next/server";
import { z } from "zod";
import { getDatabasePool } from "@/lib/database";
import { accountSession } from "@/lib/account-server";
import { ratingDevice,attachRatingCookie } from "@/lib/rating-device";
import { ratingRequestIp,validRatingOrigin } from "@/lib/rating-security";
import { loadVoiceConfig } from "./config";
import { KookClient } from "@/lib/kook/client";
import { VoiceRepository } from "./repository";
import { VoiceService } from "./service";
import { VoiceRateLimits } from "./rate-limits";
import { newManageToken,manageTokenHash } from "./secrets";
import { VoiceError,type VoiceActor } from "./types";
import { voiceTestRequired,voiceTestAuthorized } from "./access";

export const MANAGE_COOKIE = "niuren_voice_manage";
let instance:VoiceService | undefined;
export function voiceService() {
  if (!instance) {
    const pool=getDatabasePool();
    if (!pool) throw new VoiceError("牛棚语音暂时不可用。",503);
    const config=loadVoiceConfig();
    instance=new VoiceService(new VoiceRepository(pool),new KookClient(config.KOOK_BOT_TOKEN),config);
  }
  return instance;
}
export function voiceReply(data:unknown,status=200) {
  return NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store","X-Robots-Tag":"noindex"}});
}
export function voiceFailure(error:unknown) {
  if (error instanceof VoiceError) {
    const response=voiceReply({error:error.message},error.status);
    if (error.retryAfter) response.headers.set("Retry-After",String(Math.max(1,error.retryAfter)));
    return response;
  }
  if (error instanceof z.ZodError || error instanceof SyntaxError) return voiceReply({error:"请求内容无效。"},400);
  return voiceReply({error:"牛棚语音暂时不可用，请稍后再试。"},503);
}
export async function voiceBody(request:NextRequest) {
  if (!validRatingOrigin(request)) throw new VoiceError("请求来源无效。",403);
  if (!request.headers.get("content-type")?.startsWith("application/json")) throw new VoiceError("请求格式无效。",415);
  if (Number(request.headers.get("content-length") ?? 0)>2048) throw new VoiceError("请求过大。",413);
  const raw=await request.text();
  if (Buffer.byteLength(raw)>2048) throw new VoiceError("请求过大。",413);
  return JSON.parse(raw);
}
export async function voiceContext(request:NextRequest,creating=false) {
  if (voiceTestRequired() && !voiceTestAuthorized(request)) throw new VoiceError("请先输入测试口令。",403);
  const device=ratingDevice(request);
  const session=await accountSession(request.headers);
  let token=request.cookies.get(MANAGE_COOKIE)?.value;
  let tokenHash=manageTokenHash(token);
  let setManage=false;
  if (creating && (!tokenHash || !await voiceService().repo.managedTemporary(tokenHash))) {
    token=newManageToken();tokenHash=manageTokenHash(token);setManage=true;
  }
  const actor:VoiceActor={anonymousHash:device.deviceHash,manageTokenHash:tokenHash,userId:session?.user.id ?? null};
  const pool=getDatabasePool();
  if (!pool) throw new VoiceError("牛棚语音暂时不可用。",503);
  const secret=process.env.RATING_COOKIE_SECRET || (process.env.NODE_ENV!=="production"?"development-only-rating-secret-2026":"");
  if (secret.length<32) throw new VoiceError("牛棚语音暂时不可用。",503);
  const limits=new VoiceRateLimits(pool,secret);
  const ip=ratingRequestIp(request);
  return {actor,
    async limit(kind:"join"|"create"|"manage"|"claim") {await limits.consume(kind,ip,device.deviceHash);},
    async failed() {await limits.failed(ip,device.deviceHash);},
    async credentialIsStored() {
      return !!(setManage && tokenHash && await voiceService().repo.managedTemporary(tokenHash));
    },
    attach(response:NextResponse,preserveManagement=false) {
      attachRatingCookie(response,device);
      // A losing concurrent create must never replace the winning capability.
      // Preserve a failed request's cookie only if its exact hash was persisted.
      if (setManage && token && (response.status<400 || preserveManagement)) response.cookies.set(MANAGE_COOKIE,token,{
        httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/",maxAge:60*60*24*30,
      });
      return response;
    },
  };
}
