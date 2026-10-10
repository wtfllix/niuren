import type { KookClient } from "../client.ts";
import { KookApiError } from "../client.ts";
import type { KookConfig } from "../config.ts";
import { log } from "../logger.ts";
import { assertPrivatePermissions, MEMBER_ALLOW, PRIVATE_DENY } from "../permissions.ts";
import type { RoomRepository } from "./repository.ts";
import { RoomError, roomName, type PendingAction, type Room } from "./types.ts";

export class VoiceRoomService {
  constructor(public readonly repo: RoomRepository, public readonly api: KookClient,
    public readonly config: KookConfig, public readonly botId: string, public readonly now = () => new Date()) {}
  private lock<T>(owner: string, fn: () => Promise<T>) { return this.repo.lock(this.config.KOOK_GUILD_ID + ":" + owner, fn); }
  async assertCategory() {
    const category = await this.api.channelView(this.config.KOOK_PRIVATE_CATEGORY_ID);
    if (!category.is_category || category.guild_id !== this.config.KOOK_GUILD_ID) throw new RoomError("❌ 私人牛棚分类配置无效。");
    // New channels inherit the category before individual overrides can be applied.
    assertPrivatePermissions(await this.api.permissions(category.id), [this.botId]);
  }
  async ownedActive(id: string, owner: string) {
    const room = await this.repo.get(id);
    if (!room || room.guild_id !== this.config.KOOK_GUILD_ID || room.owner_user_id !== owner)
      throw new RoomError("❌ 你不是这个牛棚的房主。");
    if (room.status !== "ACTIVE" || !room.channel_id) throw new RoomError("❌ 这个牛棚已关闭或正在处理，请重新打开菜单。");
    return room;
  }
  async create(owner: string, nickname: string) {
    return this.lock(owner, async () => {
      log("room_create_requested", { guild_id: this.config.KOOK_GUILD_ID, user_id: owner });
      const existing = await this.repo.owned(this.config.KOOK_GUILD_ID, owner);
      if (existing) {
        if (existing.status === "ACTIVE") return existing;
        throw new RoomError("🐮 牛棚正在创建或关闭，请稍后再试。");
      }
      await this.assertCategory();
      const room = await this.repo.reserve(this.config.KOOK_GUILD_ID,owner,roomName(nickname || "牛友",true),this.config,this.now());
      let createdId: string | null = null;
      try {
        // Persist uncertainty before the remote side effect (crash/timeout window).
        room.creation_uncertain = true;
        await this.repo.save(room);
        const channel = await this.api.channelCreate({
          guild_id: room.guild_id, parent_id: this.config.KOOK_PRIVATE_CATEGORY_ID,
          type: 2, limit_amount: room.limit_amount, voice_quality: 2, name: room.name,
        });
        if (!channel || typeof channel.id !== "string" || !/^\d+$/.test(channel.id))
          throw new KookApiError(-2,200,true);
        createdId = channel.id;
        room.channel_id = channel.id;
        room.creation_uncertain = false;
        await this.repo.save(room);
        if (channel.type !== 2 || channel.guild_id !== room.guild_id || channel.parent_id !== this.config.KOOK_PRIVATE_CATEGORY_ID)
          throw new Error("Created channel mismatch");
        await this.api.setPermission(channel.id,"role_id","0",0,PRIVATE_DENY);
        await this.api.setPermission(channel.id,"user_id",owner,MEMBER_ALLOW,0);
        await this.api.setPermission(channel.id,"user_id",this.botId,MEMBER_ALLOW,0);
        const permissions = await this.api.permissions(channel.id);
        assertPrivatePermissions(permissions,[owner,this.botId]);
        if (!permissions.permission_users.some(p => (p.user?.id ?? p.user_id) === owner && (p.allow & MEMBER_ALLOW) === MEMBER_ALLOW))
          throw new Error("Owner permission verification failed");
        await this.repo.addMember(room.id,owner,"OWNER");
        room.status = "ACTIVE";
        room.empty_since = this.now();
        room.updated_at = this.now();
        await this.repo.save(room);
        log("room_created", this.fields(room));
        return room;
      } catch (error) {
        log("room_permission_failed", this.fields(room));
        if (createdId) {
          room.channel_id = createdId;
          room.status = "DELETING";
          // Delete even if persistence is temporarily unavailable.
          try { await this.repo.save(room); } catch { log("room_reconcile", this.fields(room)); }
          try {
            await this.api.channelDelete(createdId);
            await this.markDeleted(room);
          } catch { log("room_rollback_pending", this.fields(room)); }
        } else if (!(error instanceof KookApiError && error.ambiguous)) {
          await this.markDeleted(room);
        }
        // Ambiguous create stays quarantined: do not guess/delete unknown channels.
        throw new RoomError("❌ 创建未完成，已尝试回滚。请稍后重试；持续失败请联系管理员。");
      }
    });
  }
  private fields(room: Room) {
    return { guild_id: room.guild_id, room_id: room.id, channel_id: room.channel_id ?? undefined, user_id: room.owner_user_id };
  }
  async markDeleted(room: Room) {
    room.status = "DELETED"; room.deleted_at = this.now(); room.updated_at = this.now(); room.empty_since = null;
    await this.repo.finish(room);
  }
  async close(id: string, owner: string) {
    return this.lock(owner, async () => {
      const room = await this.repo.get(id);
      if (!room || room.guild_id !== this.config.KOOK_GUILD_ID || room.owner_user_id !== owner) throw new RoomError("❌ 你不是这个牛棚的房主。");
      if (room.status === "DELETED") return;
      if (room.status !== "ACTIVE" && room.status !== "DELETING") throw new RoomError("❌ 牛棚正在创建，请稍后再试。");
      log("room_close_requested", this.fields(room));
      await this.deleteRoom(room);
    });
  }
  private async deleteRoom(room: Room) {
    room.status = "DELETING"; room.updated_at = this.now();
    await this.repo.save(room);
    if (room.channel_id) {
      try { await this.api.channelDelete(room.channel_id); }
      catch (error) {
        if (await this.api.channelExists(room.channel_id,room.guild_id)) throw error;
      }
    }
    await this.markDeleted(room);
    log("room_deleted",this.fields(room));
  }
  async update(id: string, owner: string, change: {name?: string; capacity?: number}) {
    return this.lock(owner, async () => {
      const room = await this.ownedActive(id,owner);
      const params: Record<string,string | number> = { channel_id: room.channel_id! };
      if (change.name !== undefined) params.name = roomName(change.name);
      if (change.capacity !== undefined) {
        if (!Number.isInteger(change.capacity) || change.capacity < 2 || change.capacity > this.config.KOOK_VOICE_MAX_LIMIT)
          throw new RoomError("❌ 人数上限无效。");
        params.limit_amount = change.capacity;
      }
      await this.api.channelUpdate(params);
      if (typeof params.name === "string") room.name = params.name;
      if (typeof params.limit_amount === "number") room.limit_amount = params.limit_amount;
      room.updated_at = this.now();
      await this.repo.save(room);
      log("room_updated",this.fields(room));
      return room;
    });
  }
  async beginPending(id: string, owner: string, action: PendingAction) {
    return this.lock(owner, async () => {
      await this.ownedActive(id,owner);
      await this.repo.setPending({ user_id: owner, guild_id: this.config.KOOK_GUILD_ID,
        channel_id: this.config.KOOK_SERVICE_CHANNEL_ID,room_id: id,action,
        expires_at: new Date(this.now().getTime()+120_000),payload: {} });
    });
  }
  async handlePending(owner: string, channelId: string, mentions: string[], content: string) {
    return this.lock(owner, async () => {
      const pending = await this.repo.pending(this.config.KOOK_GUILD_ID,owner);
      if (!pending || pending.channel_id !== channelId) return null;
      if (pending.expires_at <= this.now()) { await this.repo.clearPending(pending.guild_id,owner); return null; }
      const room = await this.ownedActive(pending.room_id,owner);
      if (pending.action === "RENAME_ROOM") {
        const name = roomName(content);
        await this.api.channelUpdate({ channel_id: room.channel_id!,name });
        room.name = name; room.updated_at = this.now(); await this.repo.save(room);
        await this.repo.clearPending(pending.guild_id,owner);
        log("room_updated",this.fields(room));
        return "✅ 牛棚名称已修改为：" + name;
      }
      if (!mentions.length) return null;
      const users = [...new Set(mentions)].filter(u => u !== owner && u !== this.botId && /^\d+$/.test(u));
      const members = await this.repo.members(room.id);
      const changed: string[] = [];
      const failed: string[] = [];
      for (const user of users.slice(0,50)) {
        if (pending.action === "INVITE_MEMBERS" && members.includes(user)) continue;
        if (pending.action === "REMOVE_MEMBERS" && !members.includes(user)) continue;
        try {
          if (pending.action === "INVITE_MEMBERS") {
            // Ensure the ID is actually a member of the configured guild.
            await this.api.user(user,room.guild_id);
            // Persist intent first: restart reconciliation can reapply the permission.
            await this.repo.addMember(room.id,user,"INVITED");
            await this.api.setPermission(room.channel_id!,"user_id",user,MEMBER_ALLOW,0);
            log("room_invite",{...this.fields(room),user_id: user});
          } else {
            // Delete intent first: reconcile removes any leftover override.
            await this.repo.removeMember(room.id,user);
            await this.api.roleDelete({ channel_id: room.channel_id!,type: "user_id",value: user });
            if ((await this.api.channelUsers(room.channel_id!)).some(u => u.id === user)) await this.api.kickout(room.channel_id!,user);
            log("room_member_removed",{...this.fields(room),user_id: user});
          }
          changed.push(user);
        } catch {
          // Keep durable intent, but repair immediately when possible.
          log("room_member_operation_pending",{...this.fields(room),user_id: user});
          if (pending.action === "REMOVE_MEMBERS") {
            try {
              await this.repairPermissions(room);
              if ((await this.api.channelUsers(room.channel_id!)).some(u => u.id === user))
                await this.api.kickout(room.channel_id!,user);
              changed.push(user);
              log("room_member_removed",{...this.fields(room),user_id: user});
            }
            catch {
              // A failed revocation must not leave an excluded user with access.
              await this.deleteRoom(room);
              await this.repo.clearPending(pending.guild_id,owner);
              throw new RoomError("❌ 移除权限失败，已关闭牛棚以保护隐私。");
            }
          } else failed.push(user);
        }
      }
      await this.repo.clearPending(pending.guild_id,owner);
      const verb = pending.action === "INVITE_MEMBERS" ? "邀请" : "移出";
      return "✅ 已" + verb + " " + changed.length + " 位牛友\n" + changed.map(u => "(met)" + u + "(met)").join("\n")
        + (failed.length ? "\n⚠️ " + failed.length + " 位操作待修复，请重新打开菜单核对。" : "")
        + (pending.action === "INVITE_MEMBERS" && changed.length ? "\n他们现在已经可以看到并进入你的私人牛棚。" : "");
    });
  }
  async repairPermissions(room: Room) {
    const channel = await this.api.channelView(room.channel_id!);
    if (channel.guild_id !== room.guild_id || channel.type !== 2) throw new Error("Managed channel mismatch");
    const members = [...new Set([room.owner_user_id,this.botId,...await this.repo.members(room.id)])];
    const state = await this.api.permissions(room.channel_id!);
    for (const role of state.permission_overwrites) {
      if (String(role.role_id) !== "0" && (role.allow & PRIVATE_DENY))
        await this.api.roleDelete({ channel_id: room.channel_id!,type: "role_id",value: String(role.role_id) });
    }
    const everyone = state.permission_overwrites.find(p => String(p.role_id) === "0");
    if (!everyone || everyone.allow !== 0 || everyone.deny !== PRIVATE_DENY)
      await this.api.setPermission(room.channel_id!,"role_id","0",0,PRIVATE_DENY);
    for (const p of state.permission_users) {
      const user = p.user?.id ?? p.user_id;
      if (user && !members.includes(user)) {
        await this.api.roleDelete({ channel_id: room.channel_id!,type: "user_id",value: user });
        if ((await this.api.channelUsers(room.channel_id!)).some(u => u.id === user)) await this.api.kickout(room.channel_id!,user);
      }
    }
    for (const user of members) {
      const current = state.permission_users.find(p => (p.user?.id ?? p.user_id) === user);
      if (!current || current.allow !== MEMBER_ALLOW || current.deny !== 0)
        await this.api.setPermission(room.channel_id!,"user_id",user,MEMBER_ALLOW,0);
    }
    assertPrivatePermissions(await this.api.permissions(room.channel_id!),members);
  }
  async reconcile(resetEmpty = false) {
    for (const item of await this.repo.live(this.config.KOOK_GUILD_ID)) {
      await this.lock(item.owner_user_id,async () => {
        const room = await this.repo.get(item.id);
        if (!room || room.status === "DELETED") return;
        try {
          log("room_reconcile",this.fields(room));
          if (!room.channel_id) {
            if (room.creation_uncertain) { log("room_create_uncertain",this.fields(room)); return; }
            await this.markDeleted(room); return;
          }
          if (!await this.api.channelExists(room.channel_id,room.guild_id)) { await this.markDeleted(room); return; }
          if (room.status !== "ACTIVE") { await this.deleteRoom(room); return; }
          try { await this.repairPermissions(room); }
          catch { log("room_permission_failed",this.fields(room)); await this.deleteRoom(room); return; }
          // Occupancy during downtime is unknown; start the empty clock afresh.
          if (resetEmpty) { room.empty_since = null; room.updated_at = this.now(); await this.repo.save(room); }
        } catch { log("room_reconcile_failed",this.fields(room)); }
      });
    }
  }
  async cleanup() {
    for (const item of await this.repo.live(this.config.KOOK_GUILD_ID)) {
      await this.lock(item.owner_user_id,async () => {
        const room = await this.repo.get(item.id);
        if (!room || room.status !== "ACTIVE" || !room.channel_id) return;
        try {
          const users = await this.api.channelUsers(room.channel_id);
          if (users.length) room.empty_since = null;
          else if (!room.empty_since) room.empty_since = this.now();
          else if (this.now().getTime() - room.empty_since.getTime() >= this.config.KOOK_VOICE_EMPTY_TTL_MINUTES*60_000) {
            // Recheck immediately before deleting.
            if ((await this.api.channelUsers(room.channel_id)).length) room.empty_since = null;
            else { await this.deleteRoom(room); log("room_auto_deleted",this.fields(room)); return; }
          }
          room.updated_at = this.now(); await this.repo.save(room);
        } catch {
          // Never infer empty/missing from a failed request.
          room.empty_since = null;
          try { await this.repo.save(room); } catch { /* repaired on next scan */ }
          log("room_cleanup_failed",this.fields(room));
        }
      });
    }
    await this.repo.prune(this.now());
  }
  async observeOccupancy(channelId: string) {
    const room = (await this.repo.live(this.config.KOOK_GUILD_ID)).find(r => r.channel_id === channelId);
    if (!room) return;
    await this.lock(room.owner_user_id,async () => {
      const current = await this.repo.get(room.id);
      if (current?.status === "ACTIVE") { current.empty_since = null; await this.repo.save(current); }
    });
  }
}
