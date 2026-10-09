import { NextRequest,NextResponse } from "next/server";
import { VoiceError } from "@/lib/voice/types";
import { voiceHomePath } from "@/lib/voice/paths";
import { voiceContext,voiceService } from "@/lib/voice/web";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(request:NextRequest,{params}:{params:Promise<{code:string}>}) {
  let ctx:Awaited<ReturnType<typeof voiceContext>> | undefined;
  try {
    const {code}=await params;
    ctx=await voiceContext(request);await ctx.limit("join");
    const target=await voiceService().join(code);
    const response=NextResponse.redirect(target,303);
    response.headers.set("Cache-Control","private, no-store");
    response.headers.set("Referrer-Policy","no-referrer");
    return ctx.attach(response);
  } catch (e) {
    if (ctx && e instanceof VoiceError && e.status===404) {
      try {await ctx.failed();} catch {e=new VoiceError("牛棚语音暂时不可用。",503);}
    }
    const error=e instanceof VoiceError && e.status===429 ? "rate-limit"
      : e instanceof VoiceError && e.status===404 ? "not-found" : "unavailable";
    const response=NextResponse.redirect(new URL(voiceHomePath(error),request.url),303);
    response.headers.set("Cache-Control","private, no-store");
    return ctx ? ctx.attach(response) : response;
  }
}
