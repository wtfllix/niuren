import { NextRequest } from "next/server";
import { z } from "zod";
import { VoiceError,validateCode } from "@/lib/voice/types";
import { voiceBody,voiceContext,voiceFailure,voiceReply,voiceService } from "@/lib/voice/web";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function POST(request:NextRequest) {
  let ctx:Awaited<ReturnType<typeof voiceContext>> | undefined;
  try {
    const body=z.object({action:z.enum(["check","claim"]),code:z.string().trim().max(64)}).strict().parse(await voiceBody(request));
    ctx=await voiceContext(request);await ctx.limit("claim");
    if (!ctx.actor.userId) throw new VoiceError("请先登录，再领取固定牛棚号。",401);
    validateCode(body.code);
    const service=voiceService();
    if (body.action==="check") {
      const own=await service.repo.fixed(ctx.actor.userId);
      if (own && own.code!==body.code) throw new VoiceError("你已拥有一个固定牛棚号。",409);
      const c=await service.repo.code(body.code);
      if (!c || c.type!=="TEMPORARY" || c.status!=="AVAILABLE") throw new VoiceError("该号码暂不可领取。",409);
      return ctx.attach(voiceReply({available:true,code:body.code}));
    }
    const claimed=await service.claim(body.code,ctx.actor);
    return ctx.attach(voiceReply({code:claimed.code}));
  } catch (e) {return ctx ? ctx.attach(voiceFailure(e)) : voiceFailure(e);}
}
