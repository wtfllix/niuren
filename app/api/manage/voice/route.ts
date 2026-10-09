import { NextRequest } from "next/server";
import { z } from "zod";
import { getVoiceAdminIdentity } from "@/lib/voice/admin";
import { VoiceError,validateCode } from "@/lib/voice/types";
import { voiceBody,voiceFailure,voiceReply,voiceService } from "@/lib/voice/web";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const schema=z.discriminatedUnion("action",[
  z.object({action:z.enum(["reserve","unreserve","force-close"]),code:z.string().trim().max(64)}).strict(),
  z.object({action:z.literal("assign"),code:z.string().trim().max(64),userRef:z.string().trim().min(1).max(64),replace:z.boolean()}).strict(),
]);
export async function GET(request:NextRequest) {
  if (!await getVoiceAdminIdentity(request.headers)) return voiceReply({error:"没有管理权限。"},401);
  try {return voiceReply(await voiceService().repo.adminState());}
  catch (e) {return voiceFailure(e);}
}
export async function POST(request:NextRequest) {
  const admin=await getVoiceAdminIdentity(request.headers);
  if (!admin) return voiceReply({error:"没有管理权限。"},401);
  try {
    const body=schema.parse(await voiceBody(request));
    validateCode(body.code);
    const service=voiceService();
    if (body.action==="reserve") await service.adminReserve(body.code,admin.email);
    else if (body.action==="unreserve") await service.adminReserve(body.code,admin.email,true);
    else if (body.action==="force-close") await service.adminClose(body.code,admin.email);
    else if (body.action==="assign") {
      const users=/^[a-f0-9]{64}$/.test(body.userRef)
        ? await service.repo.pool.query<{id:string}>("SELECT id FROM auth_users WHERE id=$1 AND NOT banned",[body.userRef])
        : /^\d{1,12}$/.test(body.userRef)
          ? await service.repo.pool.query<{id:string}>("SELECT id FROM auth_users WHERE public_number=$1 AND NOT banned",[body.userRef])
          : {rows:[]};
      if (!users.rows[0]) throw new VoiceError("目标用户不存在或不可用。",404);
      await service.adminAssign(body.code,users.rows[0].id,admin.email,body.replace);
    }
    return voiceReply({ok:true});
  } catch (e) {return voiceFailure(e);}
}
