import { NextRequest } from "next/server";
import { z } from "zod";
import { voiceBody,voiceContext,voiceFailure,voiceReply,voiceService } from "@/lib/voice/web";
import { voiceRuntimeEnabled,voiceTestRequired,voiceTestAuthorized } from "@/lib/voice/access";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(request:NextRequest) {
  let ctx:Awaited<ReturnType<typeof voiceContext>> | undefined;
  try {
    if (!voiceRuntimeEnabled())
      return voiceReply({enabled:false,loggedIn:false,fixed:null,temporary:null});
    if (voiceTestRequired() && !voiceTestAuthorized(request))
      return voiceReply({enabled:false,loggedIn:false,fixed:null,temporary:null,testing:true});
    ctx=await voiceContext(request);
    await ctx.limit("manage");
    return ctx.attach(voiceReply({enabled:true,loggedIn:!!ctx.actor.userId,...await voiceService().mine(ctx.actor)}));
  } catch (e) {return ctx ? ctx.attach(voiceFailure(e)) : voiceFailure(e);}
}
export async function POST(request:NextRequest) {
  let ctx:Awaited<ReturnType<typeof voiceContext>> | undefined;
  try {
    z.object({action:z.literal("create-temporary")}).strict().parse(await voiceBody(request));
    ctx=await voiceContext(request,true);
    await ctx.limit("create");
    const session=await voiceService().createTemporary(ctx.actor);
    return ctx.attach(voiceReply({room:voiceService().publicRoom(session)},201));
  } catch (e) {
    if (!ctx) return voiceFailure(e);
    let stored=false;
    try {stored=await ctx.credentialIsStored();} catch { /* Fail closed if persistence is unavailable. */ }
    return ctx.attach(voiceFailure(e),stored);
  }
}
