import type { KookClient } from "../kook/client.ts";
import { KookApiError } from "../kook/client.ts";
import { log } from "../kook/logger.ts";
import { assertPrivatePermissions } from "../kook/permissions.ts";
import { voiceRoomName } from "./name.ts";
import { validVoiceCapacity } from "./capacity.ts";
import { voiceRuntimeEnabled } from "./access.ts";
import { OPEN_VOICE_ALLOW,OPEN_VOICE_DENY,BOT_ALLOW,assertOpenVoicePermissions,previousVoicePermissions,inviteCode } from "./permissions.ts";
import type { VoiceConfig } from "./config.ts";
import type { VoiceRepository } from "./repository.ts";
import { matchingHash } from "./secrets.ts";
import { voiceJoinPath } from "./paths.ts";
import { VoiceError,NOT_FOUND,validateCode,type VoiceActor,type VoiceCode,type VoiceSession,type PublicVoiceRoom } from "./types.ts";

export class VoiceService {
  private identity: Promise<string> | undefined;
  constructor(public readonly repo: VoiceRepository,public readonly api: KookClient,
    public readonly config: VoiceConfig,private readonly knownBotId?: string,
    public readonly now = ()=>new Date(),private readonly production = process.env.NODE_ENV==="production") {}
  private enabled() {
    if (!voiceRuntimeEnabled(this.config,this.production))
      throw new VoiceError("牛棚语音暂未开放，请稍后再来。",503);
  }
  private fields(s: VoiceSession) {return {room_id:s.id,channel_id:s.kook_channel_id ?? undefined,guild_id:s.guild_id,action:s.code};}
  private async botId() {
    if (this.knownBotId) return this.knownBotId;
    this.identity ??= this.api.me().then(u=>u.id).catch(e=>{this.identity=undefined;throw e;});
    return this.identity;
  }
  async assertCategory() {
    const category = await this.api.channelView(this.config.KOOK_VOICE_CATEGORY_ID);
    if (!category.is_category || category.guild_id!==this.config.KOOK_GUILD_ID) throw new Error("Voice category invalid");
    assertPrivatePermissions(await this.api.permissions(category.id),[await this.botId()]);
  }
  private async usable(c: VoiceCode | null) {
    return !!c && c.status==="ALLOCATED" && (c.type==="TEMPORARY" || (!!c.owner_user_id && await this.repo.userValid(c.owner_user_id)));
  }
  async query(code: string) {
    this.enabled();
    if (!/^[1-9]\d{2}$/.test(code)) throw new VoiceError(NOT_FOUND,404);
    const c = await this.repo.code(code);
    if (!await this.usable(c)) throw new VoiceError(NOT_FOUND,404);
    if (c!.type==="TEMPORARY") {
      const session = await this.repo.session(code);
      if (session?.status!=="ACTIVE") throw new VoiceError(NOT_FOUND,404);
    }
    return {ok:true,joinPath:voiceJoinPath(code)};
  }
  async createTemporary(actor: VoiceActor) {
    this.enabled();
    if (!actor.manageTokenHash) throw new VoiceError("创建凭证无效。",403);
    const code = await this.repo.allocateTemporary(actor.anonymousHash,actor.manageTokenHash);
    try {return await this.repo.lock("code:"+code.code,()=>this.start(code.code));}
    catch (error) {await this.repo.releaseTemporary(code.code);throw error;}
  }
  async claim(code: string,actor: VoiceActor) {
    this.enabled();validateCode(code);
    if (!actor.userId) throw new VoiceError("请先登录，再领取固定牛棚号。",401);
    return this.repo.lock("owner:"+actor.userId,()=>this.repo.claim(code,actor.userId!));
  }
  async join(code: string) {
    this.enabled();
    await this.query(code);
    return this.repo.lock("code:"+code,async ()=>{
      const session = await this.start(code);
      // Never redirect a CREATING/CLOSING session or an unvalidated URL.
      if (session.status!=="ACTIVE" || !session.kook_invite_url) throw new VoiceError(NOT_FOUND,404);
      inviteCode(session.kook_invite_url);
      await this.repo.used(code,this.now());
      return session.kook_invite_url;
    });
  }
  private async start(code: string): Promise<VoiceSession> {
    const c = await this.repo.code(code);
    if (!await this.usable(c)) throw new VoiceError(NOT_FOUND,404);
    let session = await this.repo.session(code);
    if (session?.status==="ACTIVE") {
      const revalidate=!session.invite_validated_at || this.now().getTime()-session.invite_validated_at.getTime()>=60_000;
      if (revalidate) {
        if (!session.kook_channel_id || !await this.api.channelExists(session.kook_channel_id,session.guild_id)) {
          await this.closeSession(session);
          return this.start(code);
        }
      }
      try {await this.ensureOpenVoicePermissions(session);}
      catch {await this.closeSession(session);throw new VoiceError("牛棚权限校验未通过，请重新创建。",503);}
      if (revalidate) await this.refreshInvite(session);
      return session;
    }
    if (session) throw new VoiceError("牛棚正在准备或关闭，请稍后再试。",503,5);
    await this.assertCategory();
    session = await this.repo.createSession(code,this.config.KOOK_GUILD_ID,"🐮 牛棚 "+code,
      this.config.KOOK_VOICE_DEFAULT_LIMIT,this.config.KOOK_VOICE_MAX_ACTIVE_SESSIONS,this.now());
    let created: string | null = null;
    try {
      session.creation_uncertain=true;await this.repo.save(session);
      const channel = await this.api.channelCreate({guild_id:session.guild_id,parent_id:this.config.KOOK_VOICE_CATEGORY_ID,
        type:2,name:session.name,limit_amount:session.limit_amount,voice_quality:2});
      if (!channel || !/^\d+$/.test(channel.id ?? "")) throw new KookApiError(-2,200,true);
      created=channel.id;session.kook_channel_id=created;session.creation_uncertain=false;
      await this.repo.save(session);
      if (channel.type!==2 || channel.guild_id!==session.guild_id || channel.parent_id!==this.config.KOOK_VOICE_CATEGORY_ID)
        throw new Error("Voice channel mismatch");
      const bot = await this.botId();
      await this.api.setPermission(created,"user_id",bot,BOT_ALLOW,0);
      const inherited = await this.api.permissions(created);
      for (const role of inherited.permission_overwrites) if (String(role.role_id)!=="0")
        await this.api.roleDelete({channel_id:created,type:"role_id",value:String(role.role_id)});
      for (const user of inherited.permission_users) {
        const id = user.user?.id ?? user.user_id;
        if (id && id!==bot) await this.api.roleDelete({channel_id:created,type:"user_id",value:id});
      }
      await this.api.setPermission(created,"role_id","0",OPEN_VOICE_ALLOW,OPEN_VOICE_DENY);
      assertOpenVoicePermissions(await this.api.permissions(created),bot);
      const invite = await this.api.inviteCreate(created);
      session.kook_invite_url=invite.url;session.kook_invite_code=inviteCode(invite.url);
      session.invite_validated_at=this.now();await this.repo.save(session);
      session.status="ACTIVE";await this.repo.save(session);
      await this.repo.used(code,this.now());
      log("voice_session_created",this.fields(session));
      return session;
    } catch (error) {
      log("voice_session_create_failed",this.fields(session));
      if (created) {
        session.kook_channel_id=created;session.status="CLOSING";
        try {await this.repo.save(session);} catch {log("voice_persistence_failed",this.fields(session));}
        // Compensation still runs if saving channel_id failed.
        try {await this.closeSession(session);} catch {log("voice_compensation_pending",this.fields(session));}
      } else if (!(error instanceof KookApiError && error.ambiguous)) await this.repo.finish(session,this.now());
      // Unknown successful remote create stays quarantined and occupies a code/slot.
      throw new VoiceError("牛棚准备失败，已尝试清理，请稍后重试。",503);
    }
  }
  private authorize(c: VoiceCode | null,actor: VoiceActor) {
    if (!c || c.status!=="ALLOCATED") throw new VoiceError("无权管理这个牛棚。",403);
    const allowed = c.type==="TEMPORARY" ? matchingHash(c.manage_token_hash,actor.manageTokenHash)
      : !!actor.userId && c.owner_user_id===actor.userId;
    if (!allowed) throw new VoiceError("无权管理这个牛棚。",403);
  }
  private async ensureOpenVoicePermissions(s:VoiceSession) {
    if (!s.kook_channel_id) throw new Error("Channel missing");
    const bot=await this.botId(),state=await this.api.permissions(s.kook_channel_id);
    try {assertOpenVoicePermissions(state,bot);return;} catch { /* Check the previous policy before changing anything. */ }
    if (!previousVoicePermissions(state,bot)) throw new Error("Unrecognized channel permissions");
    await this.api.setPermission(s.kook_channel_id,"user_id",bot,BOT_ALLOW,0);
    await this.api.setPermission(s.kook_channel_id,"role_id","0",OPEN_VOICE_ALLOW,OPEN_VOICE_DENY);
    assertOpenVoicePermissions(await this.api.permissions(s.kook_channel_id),bot);
    log("voice_permissions_upgraded",this.fields(s));
  }
  async update(code: string,actor: VoiceActor,change: {name?:string;limit?:number}) {
    this.enabled();validateCode(code);
    return this.repo.lock("code:"+code,async ()=>{
      this.authorize(await this.repo.code(code),actor);
      const s = await this.repo.session(code);
      if (!s || s.status!=="ACTIVE" || !s.kook_channel_id) throw new VoiceError("牛棚当前不可修改。",409);
      const params: Record<string,string|number> = {channel_id:s.kook_channel_id};
      if (change.name!==undefined) params.name=voiceRoomName(change.name);
      if (change.limit!==undefined) {
        if (!validVoiceCapacity(change.limit)) throw new VoiceError("人数上限必须为 2–12 的整数。");
        params.limit_amount=change.limit;
      }
      await this.api.channelUpdate(params);
      if (typeof params.name==="string") s.name=params.name;
      if (typeof params.limit_amount==="number") s.limit_amount=params.limit_amount;
      await this.repo.save(s);
      log("voice_session_updated",this.fields(s));
      return this.publicRoom(s);
    });
  }
  async close(code: string,actor: VoiceActor) {
    this.enabled();validateCode(code);
    await this.repo.lock("code:"+code,async ()=>{
      this.authorize(await this.repo.code(code),actor);
      const session = await this.repo.session(code);
      if (session) await this.closeSession(session);
      else await this.repo.releaseTemporary(code);
    });
  }
  private async invites(guild: string,channel: string) {
    const items: {channel_id:string;url_code:string;url:string}[]=[];
    for (let page=1;page<=100;page++) {
      const list = await this.api.inviteList(guild,page);
      items.push(...list.items.filter(i=>i.channel_id===channel));
      if (page>=list.meta.page_total) return items;
    }
    throw new Error("Invite listing incomplete");
  }
  private async refreshInvite(s: VoiceSession) {
    if (!s.kook_channel_id) throw new Error("Voice channel missing");
    const available=await this.invites(s.guild_id,s.kook_channel_id);
    if (!available.some(i=>i.url_code===s.kook_invite_code)) {
      // A crash during replacement leaves a recoverable compensation state.
      s.status="CREATING";await this.repo.save(s);
      const replacement=await this.api.inviteCreate(s.kook_channel_id);
      s.kook_invite_code=inviteCode(replacement.url);s.kook_invite_url=replacement.url;s.status="ACTIVE";
    }
    s.invite_validated_at=this.now();await this.repo.save(s);
  }
  async closeSession(s: VoiceSession) {
    if (s.status==="CLOSED") return;
    if (!s.kook_channel_id && s.creation_uncertain) throw new Error("Uncertain channel creation requires operator review");
    s.status="CLOSING";
    try {await this.repo.save(s);} catch {log("voice_persistence_failed",this.fields(s));}
    let inviteFailure: unknown;
    try {
      if (s.kook_channel_id) {
        const invites=await this.invites(s.guild_id,s.kook_channel_id);
        for (const invite of invites) await this.api.inviteDelete(invite.url_code,s.guild_id);
        if (s.kook_invite_code && !invites.some(i=>i.url_code===s.kook_invite_code)) {
          // Successful authoritative listing proves it already expired/deleted.
        }
      }
    } catch (error) {inviteFailure=error;}
    // Always attempt known-channel deletion even if Invite deletion failed.
    if (s.kook_channel_id) {
      try {await this.api.channelDelete(s.kook_channel_id);}
      catch (error) {if (await this.api.channelExists(s.kook_channel_id,s.guild_id)) throw error;}
    }
    if (inviteFailure && s.kook_channel_id && (await this.invites(s.guild_id,s.kook_channel_id)).length) throw inviteFailure;
    await this.repo.finish(s,this.now());
    log("voice_session_closed",this.fields(s));
  }
  publicRoom(s: VoiceSession): PublicVoiceRoom {
    return {code:s.code,name:s.name,limit:s.limit_amount,members:s.member_count,active:s.status==="ACTIVE"};
  }
  async mine(actor: VoiceActor) {
    const fixed = actor.userId ? await this.repo.fixed(actor.userId) : null;
    const temp = actor.manageTokenHash ? await this.repo.managedTemporary(actor.manageTokenHash) : null;
    const describe = async (c: VoiceCode | null) => {
      if (!c) return null;
      const s=await this.repo.session(c.code);
      return s ? this.publicRoom(s) : {code:c.code,name:"🐮 牛棚 "+c.code,limit:this.config.KOOK_VOICE_DEFAULT_LIMIT,members:0,active:false};
    };
    return {fixed:await describe(fixed),temporary:await describe(temp)};
  }
  async adminReserve(code:string,actor:string,cancel=false) {
    validateCode(code);return this.repo.lock("code:"+code,()=>this.repo.reserve(code,actor,cancel));
  }
  async adminAssign(code:string,user:string,actor:string,replace:boolean) {
    validateCode(code);
    return this.repo.lock("owner:"+user,async ()=>{
    const old=await this.repo.fixed(user);
    if (old && old.code!==code && !replace) throw new VoiceError("用户已有固定号，请明确选择替换。",409);
    const keys=[...new Set([code,...old?[old.code]:[]])].sort();
    const apply = async () => {
      // Validate before a remote deletion: invalid targets must leave old rooms intact.
      const target=await this.repo.code(code);
      if (!await this.repo.userValid(user)) throw new VoiceError("目标用户不存在或不可用。",404);
      if (!target || target.type!=="RESERVED") throw new VoiceError("只能分配预留号码。",409);
      if (target.owner_user_id && target.owner_user_id!==user) throw new VoiceError("该号码已有归属。",409);
      if (old && old.code!==code) {
        const session=await this.repo.session(old.code);
        if (session) await this.closeSession(session);
      }
      return this.repo.assign(code,user,actor,replace,old?.code ?? null);
    };
    return keys.length===2 ? this.repo.lock("code:"+keys[0],()=>this.repo.lock("code:"+keys[1],apply)) : this.repo.lock("code:"+code,apply);
    });
  }
  async adminClose(code:string,actor:string) {
    validateCode(code);
    await this.repo.lock("code:"+code,async ()=>{
      // Persist request before calling KOOK so failed actions remain auditable.
      await this.repo.auditClose(code,actor);
      const session=await this.repo.session(code);
      if (session) await this.closeSession(session);
    });
  }
  async refreshMembers(s: VoiceSession) {
    if (!s.kook_channel_id || s.status!=="ACTIVE") return;
    const users=await this.api.channelUsers(s.kook_channel_id);
    s.member_count=users.length;
    if (users.length) {s.empty_since=null;s.first_joined_at ??=this.now();}
    else if (s.first_joined_at) s.empty_since ??=this.now();
    else s.empty_since=null;
    await this.repo.save(s);
  }
  async reconcile(resetEmpty=false) {
    for (const initial of await this.repo.live(this.config.KOOK_GUILD_ID)) {
      await this.repo.lock("code:"+initial.code,async ()=>{
        const s=await this.repo.session(initial.code);
        if (!s) return;
        try {
          log("voice_reconcile",this.fields(s));
          if (s.status!=="ACTIVE") {
            if (!s.kook_channel_id && s.creation_uncertain) {log("voice_create_uncertain",this.fields(s));return;}
            await this.closeSession(s);return;
          }
          if (!s.kook_channel_id || !await this.api.channelExists(s.kook_channel_id,s.guild_id)) {await this.closeSession(s);return;}
          if (!await this.usable(await this.repo.code(s.code))) {await this.closeSession(s);return;}
          try {await this.ensureOpenVoicePermissions(s);}
          catch {await this.closeSession(s);return;}
          await this.refreshInvite(s);
          if (resetEmpty) s.empty_since=null;
          await this.refreshMembers(s);
        } catch {log("voice_reconcile_failed",this.fields(s));}
      });
    }
    await this.repo.releaseOrphanCodes();
    // A crash after allocating a code but before recording CREATING has no
    // remote resource: KOOK mutations always happen after session persistence.
    const cutoff=new Date(this.now().getTime()-this.config.VOICE_UNUSED_TTL_MINUTES*60_000);
    for (const candidate of await this.repo.abandonedTemporary(cutoff)) {
      await this.repo.lock("code:"+candidate.code,async ()=>{
        const current=await this.repo.code(candidate.code);
        if (current?.type==="TEMPORARY" && current.status==="ALLOCATED" && current.updated_at<=cutoff && !await this.repo.session(current.code)) {
          await this.repo.releaseTemporary(current.code);
          log("voice_code_recovered",{action:current.code});
        }
      });
    }
  }
  async cleanup() {
    for (const initial of await this.repo.live(this.config.KOOK_GUILD_ID)) {
      await this.repo.lock("code:"+initial.code,async ()=>{
        const s=await this.repo.session(initial.code);
        if (!s || s.status!=="ACTIVE") return;
        try {
          await this.refreshMembers(s);
          const unused=!s.first_joined_at && this.now().getTime()-s.created_at.getTime()>=this.config.VOICE_UNUSED_TTL_MINUTES*60_000;
          const empty=!!s.first_joined_at && !!s.empty_since && this.now().getTime()-s.empty_since.getTime()>=this.config.VOICE_EMPTY_TTL_MINUTES*60_000;
          if ((unused || empty) && s.member_count===0) {
            await this.refreshMembers(s);
            if (s.member_count===0) {await this.closeSession(s);log("voice_auto_closed",this.fields(s));}
          }
        } catch {
          s.empty_since=null;
          try {await this.repo.save(s);} catch { /* next reconcile */ }
          log("voice_cleanup_failed",this.fields(s));
        }
      });
    }
  }
}
