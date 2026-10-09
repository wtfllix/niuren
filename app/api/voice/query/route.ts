import { NextRequest } from "next/server";
import { z } from "zod";
import { VoiceError } from "@/lib/voice/types";
import { voiceBody,voiceContext,voiceFailure,voiceReply,voiceService } from "@/lib/voice/web";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function POST(request:NextRequest) {
  let ctx:Awaited<ReturnType<typeof voiceContext>> | undefined;
  try {
    const body=z.object({code:z.string().trim().max(64)}).strict().parse(await voiceBody(request));
    ctx=await voiceContext(request);await ctx.limit("join");
    return ctx.attach(voiceReply(await voiceService().query(body.code)));
  } catch (e) {
    if (ctx && e instanceof VoiceError && e.status===404) {
      try {await ctx.failed();} catch (error) {return ctx.attach(voiceFailure(error));}
    }
    return ctx ? ctx.attach(voiceFailure(e)) : voiceFailure(e);
  }
}
