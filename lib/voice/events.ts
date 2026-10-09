import { createHash } from "node:crypto";
import { z } from "zod";
import { log } from "../kook/logger.ts";
import type { VoiceService } from "./service.ts";

const schema=z.object({
  type:z.literal(255),target_id:z.string(),msg_id:z.string().optional(),
  extra:z.object({type:z.enum(["joined_channel","exited_channel","deleted_channel"]),
    body:z.object({channel_id:z.string().optional(),id:z.string().optional(),user_id:z.string().optional(),
      joined_at:z.number().optional(),exited_at:z.number().optional()}).passthrough()}),
});
export class VoiceEvents {
  constructor(private readonly service:VoiceService) {}
  async handle(raw:unknown) {
    const parsed=schema.safeParse(raw);
    if (!parsed.success) return; // No chat, @bot, Card or website identity binding.
    const e=parsed.data;
    if (e.target_id!==this.service.config.KOOK_GUILD_ID) return;
    const channel=e.extra.body.channel_id ?? e.extra.body.id;
    if (!channel) return;
    const initial=await this.service.repo.sessionByChannel(channel);
    if (!initial) return; // Never touch unknown/admin channels in the category.
    await this.service.repo.lock("code:"+initial.code,async ()=>{
      const session=await this.service.repo.session(initial.code);
      if (!session || session.kook_channel_id!==channel) return;
      log("voice_channel_event",{room_id:session.id,channel_id:channel,user_id:e.extra.body.user_id,action:e.extra.type});
      if (e.extra.type==="deleted_channel") {
        await this.service.closeSession(session);return;
      }
      if (session.status!=="ACTIVE") return;
      if (e.extra.type==="joined_channel") {
        const fallback=createHash("sha256").update(JSON.stringify(e.extra.body)).digest("hex");
        // Missing stable timestamps/message identity: authoritative refresh instead of delta.
        if (!e.msg_id && !e.extra.body.joined_at) await this.service.refreshMembers(session);
        else await this.service.repo.joined(session,e.msg_id ? e.target_id+":"+e.msg_id : channel+":"+fallback,this.service.now());
      } else await this.service.refreshMembers(session);
    });
  }
}
