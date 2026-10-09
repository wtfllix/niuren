import { NextRequest } from "next/server";
import { z } from "zod";
import { voiceBody,voiceContext,voiceFailure,voiceReply,voiceService } from "@/lib/voice/web";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const schema=z.discriminatedUnion("action",[
  z.object({action:z.literal("close")}).strict(),
  z.object({action:z.literal("update"),name:z.string().trim().min(1).max(100).optional(),limit:z.number().int().min(2).max(99).optional()}).strict(),
]);
export async function POST(request:NextRequest,{params}:{params:Promise<{code:string}>}) {
  let ctx:Awaited<ReturnType<typeof voiceContext>> | undefined;
  try {
    const {code}=await params;
    const body=schema.parse(await voiceBody(request));
    ctx=await voiceContext(request);await ctx.limit("manage");
    if (body.action==="close") {
      await voiceService().close(code,ctx.actor);
      return ctx.attach(voiceReply({ok:true}));
    }
    return ctx.attach(voiceReply({room:await voiceService().update(code,ctx.actor,{name:body.name,limit:body.limit})}));
  } catch (e) {return ctx ? ctx.attach(voiceFailure(e)) : voiceFailure(e);}
}
