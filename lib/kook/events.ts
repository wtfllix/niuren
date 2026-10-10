import { z } from "zod";
import { ACTION, parseAction } from "./actions.ts";
import { buildCapacityCard, buildCard, buildCloseConfirmationCard, buildCreateRoomCard, buildHelpCard,
  buildRoomDashboardCard, buildRoomSettingsCard, type Card } from "./cards.ts";
import { log } from "./logger.ts";
import type { VoiceRoomService } from "./voice-rooms/service.ts";
import { RoomError, type CardContext, type Room } from "./voice-rooms/types.ts";
import type { PgRoomRepository } from "./voice-rooms/repository.ts";

const eventSchema = z.object({
  type: z.number(),channel_type: z.string(),target_id: z.string(),author_id: z.string(),
  content: z.string().default(""),msg_id: z.string().optional(),
  extra: z.object({
    guild_id: z.string().optional(),type: z.union([z.string(),z.number()]).optional(),
    mention: z.array(z.string()).optional(),
    author: z.object({ bot: z.boolean().optional(),nickname: z.string().optional(),username: z.string().optional() }).optional(),
    body: z.unknown().optional(),
  }).passthrough(),
});
const clickSchema = z.object({ msg_id: z.string(),user_id: z.string().regex(/^\d+$/),
  value: z.string().max(100),target_id: z.string(),user_info: z.object({
    nickname: z.string().optional(),username: z.string().optional(),
  }).optional() });
export class KookEvents {
  // Bounds command spam without retaining an unbounded set of users.
  private recent = new Map<string,number>();
  constructor(public readonly service: VoiceRoomService, public readonly repo: PgRoomRepository) {}
  async send(user: string,card: Card,room: Room | null = null,override?: "temporary" | "direct" | "channel") {
    const { api,config } = this.service;
    let delivery = override ?? config.KOOK_CARD_DELIVERY;
    let message: {msg_id: string};
    try {
      message = delivery === "direct"
        ? await api.directMessage({ type: 10,target_id: user,content: card.content })
        : await api.messageCreate({ type: 10,target_id: config.KOOK_SERVICE_CHANNEL_ID,content: card.content,
          ...delivery === "temporary" ? { temp_target_id: user } : {} });
    } catch {
      // Temporary API rejection falls back to a documented private-message Card.
      // Missing click events need the explicit smoke test / delivery config.
      if (delivery !== "temporary") throw new Error("Card delivery failed");
      delivery = "direct";
      message = await api.directMessage({ type: 10,target_id: user,content: card.content });
    }
    await this.repo.putCard({ msg_id: message.msg_id,guild_id: config.KOOK_GUILD_ID,
      target_id: delivery === "direct" ? user : config.KOOK_SERVICE_CHANNEL_ID,
      user_id: user,room_id: room?.id ?? null,actions: card.actions,
      expires_at: new Date(this.service.now().getTime()+(delivery === "channel" ? 60_000 : 600_000)),delivery });
    log("kook_card_sent",{msg_id: message.msg_id,user_id: user,delivery});
  }
  async handleCardSmoke(raw: unknown) {
    const event = eventSchema.safeParse(raw);
    if (!event.success || event.data.extra.type !== "message_btn_click") return;
    const click = clickSchema.safeParse(event.data.extra.body);
    // Deliberately restricted: this mode cannot create/change/delete rooms.
    if (click.success && click.data.value === ACTION.HELP) await this.handle(raw);
  }
  async dashboard(user: string, created = false) {
    const room = await this.repo.owned(this.service.config.KOOK_GUILD_ID,user);
    if (!room) return this.send(user,buildCreateRoomCard());
    if (room.status !== "ACTIVE") return this.send(user,buildCard("🐮 牛棚处理中","你的牛棚正在创建、关闭或等待恢复，请稍后再试。"));
    const count = (await this.service.api.channelUsers(room.channel_id!)).length;
    await this.send(user,buildRoomDashboardCard(room,count,created),room);
  }
  async handle(raw: unknown) {
    const parsed = eventSchema.safeParse(raw);
    if (!parsed.success) { log("kook_event_invalid"); return; }
    const e = parsed.data;
    if (e.extra.type === "message_btn_click") {
      const click = clickSchema.safeParse(e.extra.body);
      if (!click.success) return;
      const b = click.data;
      log("kook_button_received",{user_id: b.user_id,action: b.value});
      try { await this.button(b); }
      catch (error) { await this.report(b.user_id,error); }
      return;
    }
    if (["joined_channel","exited_channel"].includes(String(e.extra.type))) {
      const body = z.object({ channel_id: z.string() }).safeParse(e.extra.body);
      if (body.success) await this.service.observeOccupancy(body.data.channel_id);
      return;
    }
    const config = this.service.config;
    if (e.channel_type === "GROUP" && [1,9].includes(e.type) && e.target_id === config.KOOK_SERVICE_CHANNEL_ID) {
      log("kook_service_message",{guild_id: e.extra.guild_id,channel_id: e.target_id,user_id: e.author_id,
        action: (e.extra.mention ?? []).includes(this.service.botId) ? "bot_mentioned" : "not_mentioned"});
    }
    if (e.channel_type !== "GROUP" || ![1,9].includes(e.type)
      || e.target_id !== config.KOOK_SERVICE_CHANNEL_ID || e.extra.guild_id !== config.KOOK_GUILD_ID
      || e.author_id === this.service.botId || e.extra.author?.bot || !/^\d+$/.test(e.author_id)) return;
    try {
      const mentions = e.extra.mention ?? [];
      // Explicit @bot opens/cancels a pending flow, so mention isn't consumed as a rename.
      if (mentions.includes(this.service.botId)) {
        const timestamp = this.service.now().getTime();
        const last = this.recent.get(e.author_id);
        if (last !== undefined && timestamp-last < 1500) return;
        if (this.recent.size > 2000) this.recent.clear();
        this.recent.set(e.author_id,timestamp);
        await this.repo.clearPending(config.KOOK_GUILD_ID,e.author_id);
        if (e.content.includes("测试临时按钮")) {
          if (!config.KOOK_ADMIN_USER_IDS.includes(e.author_id)) throw new RoomError("❌ 仅配置的管理员可以测试临时按钮。");
          await this.send(e.author_id,buildCard("🧪 临时 Card 点击测试","请点击按钮。应只对你可见；点击成功后会收到帮助 Card。",[
            {label: "测试 return-val",value: ACTION.HELP},
          ]),null,"temporary");
          log("kook_smoke_card_sent",{user_id: e.author_id});
        } else if (e.content.includes("初始化牛棚菜单") || e.content.includes("重建牛棚菜单")) {
          if (!config.KOOK_ADMIN_USER_IDS.includes(e.author_id)) throw new RoomError("❌ 仅配置的管理员可以初始化菜单。");
          await this.initialize(e.author_id,e.content.includes("重建牛棚菜单"));
        } else await this.dashboard(e.author_id);
      } else {
        const feedback = await this.service.handlePending(e.author_id,e.target_id,mentions,e.content);
        if (feedback) await this.send(e.author_id,buildCard("🐮 私人牛棚",feedback,[],true));
      }
    } catch (error) { await this.report(e.author_id,error); }
  }
  private async report(user: string,error: unknown) {
    log("kook_operation_error",{user_id: user});
    try {
      await this.send(user,buildCard("🐮 私人牛棚",error instanceof RoomError ? error.message : "❌ 服务暂时繁忙，请稍后重试。"));
    } catch { log("kook_error_card_failed",{user_id: user}); }
  }
  async button(b: z.infer<typeof clickSchema>) {
    const {config} = this.service;
    const action = parseAction(b.value,config.KOOK_VOICE_MAX_LIMIT);
    const context = await this.repo.card(b.msg_id);
    if (!context || context.guild_id !== config.KOOK_GUILD_ID || (context.expires_at && context.expires_at <= this.service.now()))
      throw new RoomError("❌ 菜单已失效，请重新 @我打开。");
    if (context.user_id && context.user_id !== b.user_id) throw new RoomError("❌ 你不是这个牛棚的房主。");
    // Some private-message events use chat_code/empty target_id. The DB message
    // identity and recipient check are authoritative for direct cards.
    if (context.delivery !== "direct" && b.target_id !== context.target_id) throw new RoomError("❌ 菜单来源无效。");
    if (!action || !context.actions.includes(b.value)) throw new RoomError("❌ 按钮参数无效。");
    log("kook_card_button_verified",{msg_id: b.msg_id,user_id: b.user_id,action: b.value,delivery: context.delivery});
    if (action.value === ACTION.CREATE) {
      // A stale pre-creation Card must not create another room after close.
      if (context.delivery !== "fixed") await this.repo.deleteCard(context.msg_id);
      const user = await this.service.api.user(b.user_id,config.KOOK_GUILD_ID);
      await this.service.create(b.user_id,user.nickname || user.username || "牛友");
      await this.dashboard(b.user_id,true); return;
    }
    if (action.value === ACTION.HELP) { await this.send(b.user_id,buildHelpCard()); return; }
    if (!context.room_id) {
      if (action.value === ACTION.DASHBOARD) { await this.dashboard(b.user_id); return; }
      throw new RoomError("❌ 菜单已失效，请重新 @我打开。");
    }
    const room = await this.service.ownedActive(context.room_id,b.user_id);
    switch (action.value) {
      case ACTION.DASHBOARD:
      case ACTION.CANCEL:
        await this.repo.deleteCard(context.msg_id);
        await this.dashboard(b.user_id); break;
      case ACTION.SETTINGS: await this.send(b.user_id,buildRoomSettingsCard(room),room); break;
      case ACTION.CAPACITY:
        if (action.capacity !== undefined) {
          await this.service.update(room.id,b.user_id,{ capacity: action.capacity });
          await this.dashboard(b.user_id);
        } else await this.send(b.user_id,buildCapacityCard(room,config.KOOK_VOICE_MAX_LIMIT),room);
        break;
      case ACTION.CLOSE: await this.send(b.user_id,buildCloseConfirmationCard(),room); break;
      case ACTION.CONFIRM:
        await this.repo.deleteCard(context.msg_id);
        await this.service.close(room.id,b.user_id);
        await this.send(b.user_id,buildCard("🐮 私人牛棚已关闭","需要时再次 @我，就可以重新创建。")); break;
      case ACTION.INVITE:
      case ACTION.REMOVE:
      case ACTION.RENAME: {
        const pending = action.value === ACTION.INVITE ? "INVITE_MEMBERS" : action.value === ACTION.REMOVE ? "REMOVE_MEMBERS" : "RENAME_ROOM";
        await this.service.beginPending(room.id,b.user_id,pending);
        const text = pending === "RENAME_ROOM" ? "请在 2 分钟内到牛棚服务频道发送新的名称。"
          : "请在 2 分钟内到牛棚服务频道 @ 你想" + (pending === "INVITE_MEMBERS" ? "邀请" : "移除") + "的成员。\n可以一次 @ 多个人。";
        await this.send(b.user_id,buildCard(pending === "RENAME_ROOM" ? "✏️ 修改牛棚名称" : pending === "INVITE_MEMBERS" ? "👥 邀请牛友" : "🚪 移除牛友",text),room);
        break;
      }
    }
  }
  async initialize(user: string,rebuild: boolean) {
    const { config,api } = this.service;
    if (!config.KOOK_ADMIN_USER_IDS.includes(user)) throw new RoomError("❌ 仅配置的管理员可以初始化菜单。");
    await this.repo.lock("entry:" + config.KOOK_GUILD_ID,async () => {
      const result = await this.repo.pool.query<{msg_id: string; channel_id: string; pinned: boolean}>(
        "SELECT * FROM kook_bot_entries WHERE guild_id=$1",[config.KOOK_GUILD_ID]);
      const old = result.rows[0];
      if (old && !rebuild) {
        const card = buildCreateRoomCard(true);
        await this.repo.putCard({msg_id: old.msg_id,guild_id: config.KOOK_GUILD_ID,target_id: old.channel_id,
          user_id: null,room_id: null,actions: card.actions,expires_at: null,delivery: "fixed"});
        if (!old.pinned) {
          await api.messagePin(old.msg_id,old.channel_id);
          await this.repo.pool.query("UPDATE kook_bot_entries SET pinned=TRUE WHERE guild_id=$1",[config.KOOK_GUILD_ID]);
        }
        await this.send(user,buildCard("🐮 固定入口已存在","不会重复发送。若旧消息已删除，请使用「重建牛棚菜单」。")); return;
      }
      if (old) {
        // Invalidate first. A deleted/missing old message doesn't need a new delete.
        await this.repo.deleteCard(old.msg_id);
        try { await api.messageView(old.msg_id); }
        catch { /* Explicit rebuild can proceed when the old message is missing. */ }
        try { await api.messageDelete(old.msg_id); } catch { log("kook_entry_old_delete_failed"); }
      }
      const card = buildCreateRoomCard(true);
      const message = await api.messageCreate({ type: 10,target_id: config.KOOK_SERVICE_CHANNEL_ID,content: card.content });
      await this.repo.pool.query("INSERT INTO kook_bot_entries(guild_id,channel_id,msg_id,pinned) VALUES($1,$2,$3,FALSE) ON CONFLICT(guild_id) DO UPDATE SET channel_id=EXCLUDED.channel_id,msg_id=EXCLUDED.msg_id,pinned=FALSE",
        [config.KOOK_GUILD_ID,config.KOOK_SERVICE_CHANNEL_ID,message.msg_id]);
      const context: CardContext = { msg_id: message.msg_id,guild_id: config.KOOK_GUILD_ID,target_id: config.KOOK_SERVICE_CHANNEL_ID,
        user_id: null,room_id: null,actions: card.actions,expires_at: null,delivery: "fixed" };
      await this.repo.putCard(context);
      await api.messagePin(message.msg_id,config.KOOK_SERVICE_CHANNEL_ID);
      await this.repo.pool.query("UPDATE kook_bot_entries SET pinned=TRUE WHERE guild_id=$1",[config.KOOK_GUILD_ID]);
      await this.send(user,buildCard("✅ 牛棚菜单已初始化","固定入口已发送并置顶。"));
    });
  }
  async expirePublicCards() {
    for (const card of await this.repo.expiredCards(this.service.now())) {
      try {
        await this.service.api.messageDelete(card.msg_id);
        await this.repo.deleteCard(card.msg_id);
      } catch { log("kook_card_delete_failed"); }
    }
  }
}
