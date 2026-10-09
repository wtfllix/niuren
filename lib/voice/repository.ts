import { randomInt,randomUUID } from "node:crypto";
import type { Pool,PoolClient } from "pg";
import { DatabaseRepository } from "../database-locks.ts";
import { VoiceError,type VoiceCode,type VoiceSession } from "./types.ts";

export class VoiceRepository extends DatabaseRepository {
  constructor(pool: Pool) {super(pool,"voice");}
  async code(code: string) {return (await this.db.query<VoiceCode>("SELECT * FROM voice_codes WHERE code=$1",[code])).rows[0] ?? null;}
  async fixed(user: string) {return (await this.db.query<VoiceCode>("SELECT * FROM voice_codes WHERE owner_user_id=$1 AND type IN ('FIXED','RESERVED') AND status='ALLOCATED'",[user])).rows[0] ?? null;}
  async temporary(browser: string) {return (await this.db.query<VoiceCode>("SELECT * FROM voice_codes WHERE anonymous_owner_hash=$1 AND type='TEMPORARY' AND status='ALLOCATED'",[browser])).rows[0] ?? null;}
  async session(code: string) {return (await this.db.query<VoiceSession>("SELECT * FROM voice_sessions WHERE code=$1 AND status<>'CLOSED'",[code])).rows[0] ?? null;}
  async sessionByChannel(channel: string) {return (await this.db.query<VoiceSession>("SELECT * FROM voice_sessions WHERE kook_channel_id=$1 AND status<>'CLOSED'",[channel])).rows[0] ?? null;}
  async live(guild: string) {return (await this.db.query<VoiceSession>("SELECT * FROM voice_sessions WHERE guild_id=$1 AND status<>'CLOSED' ORDER BY created_at",[guild])).rows;}
  private async allocationLock(client: PoolClient) {await client.query("SELECT pg_advisory_xact_lock(hashtextextended('voice:allocation',0))");}
  async allocateTemporary(browser: string,tokenHash: string) {
    return this.transaction(async client=>{
      await this.allocationLock(client);
      const existing = (await client.query<VoiceCode>("SELECT * FROM voice_codes WHERE (anonymous_owner_hash=$1 OR manage_token_hash=$2) AND type='TEMPORARY' AND status='ALLOCATED'",[browser,tokenHash])).rows[0];
      if (existing) {
        if (existing.manage_token_hash!==tokenHash) throw new VoiceError("此浏览器已有临时牛棚，请使用原创建凭证管理。",409);
        return existing;
      }
      const available = (await client.query<{code: string}>("SELECT code FROM voice_codes WHERE type='TEMPORARY' AND status='AVAILABLE' AND NOT EXISTS (SELECT 1 FROM voice_sessions WHERE voice_sessions.code=voice_codes.code AND status<>'CLOSED') ORDER BY code")).rows;
      if (!available.length) throw new VoiceError("牛棚号码暂时已满，请稍后再试。",503);
      for (let attempt=0;attempt<12 && available.length;attempt++) {
        const candidate = available.splice(randomInt(available.length),1)[0].code;
        const result = await client.query<VoiceCode>("UPDATE voice_codes SET status='ALLOCATED',anonymous_owner_hash=$2,manage_token_hash=$3,owner_user_id=NULL,created_at=NOW(),updated_at=NOW() WHERE code=$1 AND type='TEMPORARY' AND status='AVAILABLE' RETURNING *",[candidate,browser,tokenHash]);
        if (result.rows[0]) return result.rows[0];
      }
      throw new VoiceError("牛棚分配繁忙，请稍后重试。",503);
    });
  }
  async claim(code: string,user: string) {
    return this.transaction(async client=>{
      await this.allocationLock(client);
      const member = await client.query("SELECT id FROM auth_users WHERE id=$1 AND NOT banned",[user]);
      if (!member.rowCount) throw new VoiceError("请先登录。",401);
      const target = (await client.query<VoiceCode>("SELECT * FROM voice_codes WHERE code=$1 FOR UPDATE",[code])).rows[0];
      if (!target || target.type==="RESERVED") throw new VoiceError("该号码暂不可领取。",409);
      if (target.type==="FIXED" && target.owner_user_id===user) return target;
      const owned = await client.query("SELECT code FROM voice_codes WHERE owner_user_id=$1 AND type IN ('FIXED','RESERVED')",[user]);
      if (owned.rowCount) throw new VoiceError("你已拥有一个固定牛棚号。",409);
      const result = await client.query<VoiceCode>("UPDATE voice_codes SET type='FIXED',status='ALLOCATED',owner_user_id=$2,anonymous_owner_hash=NULL,manage_token_hash=NULL,created_at=NOW(),updated_at=NOW() WHERE code=$1 AND type='TEMPORARY' AND status='AVAILABLE' AND NOT EXISTS (SELECT 1 FROM voice_sessions WHERE code=$1 AND status<>'CLOSED') RETURNING *",[code,user]);
      if (!result.rows[0]) throw new VoiceError("该号码暂不可领取。",409);
      return result.rows[0];
    });
  }
  async createSession(code: string,guild: string,name: string,limit: number,max: number,now = new Date()) {
    return this.transaction(async client=>{
      await this.allocationLock(client);
      const existing = (await client.query<VoiceSession>("SELECT * FROM voice_sessions WHERE code=$1 AND status<>'CLOSED'",[code])).rows[0];
      if (existing) return existing;
      const count = (await client.query<{n: number}>("SELECT COUNT(*)::int AS n FROM voice_sessions WHERE guild_id=$1 AND status<>'CLOSED'",[guild])).rows[0].n;
      if (count>=max) throw new VoiceError("当前牛棚语音已满，请稍后再试。",503);
      return (await client.query<VoiceSession>("INSERT INTO voice_sessions(id,code,guild_id,name,limit_amount,status,created_at,updated_at) VALUES($1,$2,$3,$4,$5,'CREATING',$6,$6) RETURNING *",[randomUUID(),code,guild,name,limit,now])).rows[0];
    });
  }
  async save(s: VoiceSession) {
    await this.db.query("UPDATE voice_sessions SET kook_channel_id=$2,kook_invite_url=$3,kook_invite_code=$4,status=$5,name=$6,limit_amount=$7,member_count=$8,empty_since=$9,first_joined_at=$10,creation_uncertain=$11,invite_validated_at=$12,updated_at=NOW(),closed_at=$13 WHERE id=$1",
      [s.id,s.kook_channel_id,s.kook_invite_url,s.kook_invite_code,s.status,s.name,s.limit_amount,s.member_count,s.empty_since,s.first_joined_at,s.creation_uncertain,s.invite_validated_at,s.closed_at]);
  }
  async releaseTemporary(code: string) {
    await this.db.query("UPDATE voice_codes SET status='AVAILABLE',anonymous_owner_hash=NULL,manage_token_hash=NULL,updated_at=NOW() WHERE code=$1 AND type='TEMPORARY' AND NOT EXISTS (SELECT 1 FROM voice_sessions WHERE code=$1 AND status<>'CLOSED')",[code]);
  }
  async finish(s: VoiceSession,now: Date) {
    await this.transaction(async client=>{
      await client.query("UPDATE voice_sessions SET status='CLOSED',member_count=0,empty_since=NULL,closed_at=$2,updated_at=$2 WHERE id=$1",[s.id,now]);
      await client.query("UPDATE voice_codes SET status='AVAILABLE',anonymous_owner_hash=NULL,manage_token_hash=NULL,updated_at=$2 WHERE code=$1 AND type='TEMPORARY'",[s.code,now]);
    });
  }
  async used(code: string,now: Date) {await this.db.query("UPDATE voice_codes SET last_used_at=$2,updated_at=$2 WHERE code=$1",[code,now]);}
  async userValid(user: string) {return Boolean((await this.db.query("SELECT id FROM auth_users WHERE id=$1 AND NOT banned",[user])).rowCount);}
  async releaseOrphanCodes() {
    await this.transaction(async client=>{
      await this.allocationLock(client);
      await client.query("UPDATE voice_codes SET type=CASE WHEN type='FIXED' THEN 'TEMPORARY' ELSE 'RESERVED' END,status=CASE WHEN type='FIXED' THEN 'AVAILABLE' ELSE 'RESERVED' END,updated_at=NOW() WHERE owner_user_id IS NULL AND (type='FIXED' OR (type='RESERVED' AND status='ALLOCATED')) AND NOT EXISTS (SELECT 1 FROM voice_sessions WHERE code=voice_codes.code AND status<>'CLOSED')");
    });
  }
  async managedTemporary(hash: string) {return (await this.db.query<VoiceCode>("SELECT * FROM voice_codes WHERE manage_token_hash=$1 AND type='TEMPORARY' AND status='ALLOCATED'",[hash])).rows[0] ?? null;}
  async abandonedTemporary(before:Date) {
    return (await this.db.query<VoiceCode>("SELECT * FROM voice_codes WHERE type='TEMPORARY' AND status='ALLOCATED' AND updated_at<=$1 AND NOT EXISTS (SELECT 1 FROM voice_sessions WHERE code=voice_codes.code AND status<>'CLOSED')",[before])).rows;
  }
  async joined(s: VoiceSession,eventId: string,now: Date) {
    await this.transaction(async client=>{
      const result = await client.query("INSERT INTO voice_worker_events(event_id,voice_session_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING event_id",[eventId,s.id]);
      if (!result.rowCount) return;
      await client.query("UPDATE voice_sessions SET member_count=member_count+1,empty_since=NULL,first_joined_at=COALESCE(first_joined_at,$2),updated_at=$2 WHERE id=$1 AND status='ACTIVE'",[s.id,now]);
    });
  }
  async reserve(code: string,actor: string,cancel = false) {
    return this.transaction(async client=>{
      await this.allocationLock(client);
      const before = (await client.query<VoiceCode>("SELECT * FROM voice_codes WHERE code=$1 FOR UPDATE",[code])).rows[0];
      if (!before) throw new VoiceError("号码无效。");
      if (cancel) {
        if (before.type!=="RESERVED") throw new VoiceError("该号码未预留。",409);
        await client.query("UPDATE voice_codes SET type=CASE WHEN owner_user_id IS NULL THEN 'TEMPORARY' ELSE 'FIXED' END,status=CASE WHEN owner_user_id IS NULL THEN 'AVAILABLE' ELSE 'ALLOCATED' END,updated_at=NOW() WHERE code=$1",[code]);
      } else {
        if (before.owner_user_id || before.status==="ALLOCATED" || (await client.query("SELECT 1 FROM voice_sessions WHERE code=$1 AND status<>'CLOSED'",[code])).rowCount)
          throw new VoiceError("号码已被占用，不能预留。",409);
        await client.query("UPDATE voice_codes SET type='RESERVED',status='RESERVED',updated_at=NOW() WHERE code=$1",[code]);
      }
      const after = (await client.query<VoiceCode>("SELECT * FROM voice_codes WHERE code=$1",[code])).rows[0];
      await this.audit(client,actor,cancel?"unreserve":"reserve",code,null,before,after);
      return after;
    });
  }
  private state(c: VoiceCode | null) {return c ? {code:c.code,type:c.type,status:c.status,ownerUserId:c.owner_user_id} : {};}
  private async audit(client: Pick<PoolClient,"query">,actor: string,action: string,code: string,user: string | null,before: VoiceCode | null,after: VoiceCode | null) {
    await client.query("INSERT INTO voice_admin_audit(id,actor,action,code,target_user_id,before_state,after_state) VALUES($1,$2,$3,$4,$5,$6,$7)",
      [randomUUID(),actor,action,code,user,JSON.stringify(this.state(before)),JSON.stringify(this.state(after))]);
  }
  async assign(code: string,user: string,actor: string,replace: boolean,expectedOld: string | null) {
    return this.transaction(async client=>{
      await this.allocationLock(client);
      if (!(await client.query("SELECT id FROM auth_users WHERE id=$1 AND NOT banned",[user])).rowCount) throw new VoiceError("目标用户不存在或不可用。",404);
      const target = (await client.query<VoiceCode>("SELECT * FROM voice_codes WHERE code=$1 FOR UPDATE",[code])).rows[0];
      if (!target || target.type!=="RESERVED") throw new VoiceError("只能分配预留号码。",409);
      if (target.owner_user_id && target.owner_user_id!==user) throw new VoiceError("该号码已有归属。",409);
      const old = (await client.query<VoiceCode>("SELECT * FROM voice_codes WHERE owner_user_id=$1 AND type IN ('FIXED','RESERVED')",[user])).rows[0] ?? null;
      if (old && old.code!==code) {
        if (!replace) throw new VoiceError("用户已有固定号，请明确选择替换。",409);
        if (old.code!==expectedOld) throw new VoiceError("用户号码状态已变化，请刷新后重试。",409);
        if ((await client.query("SELECT 1 FROM voice_sessions WHERE code=$1 AND status<>'CLOSED'",[old.code])).rowCount) throw new VoiceError("原固定牛棚尚未关闭。",409);
        await client.query("UPDATE voice_codes SET owner_user_id=NULL,type=CASE WHEN type='FIXED' THEN 'TEMPORARY' ELSE 'RESERVED' END,status=CASE WHEN type='FIXED' THEN 'AVAILABLE' ELSE 'RESERVED' END,updated_at=NOW() WHERE code=$1",[old.code]);
        const released = (await client.query<VoiceCode>("SELECT * FROM voice_codes WHERE code=$1",[old.code])).rows[0];
        await this.audit(client,actor,"replace_fixed_release",old.code,user,old,released);
      }
      await client.query("UPDATE voice_codes SET owner_user_id=$2,status='ALLOCATED',updated_at=NOW() WHERE code=$1",[code,user]);
      const after = (await client.query<VoiceCode>("SELECT * FROM voice_codes WHERE code=$1",[code])).rows[0];
      await this.audit(client,actor,replace?"assign_replace":"assign",code,user,target,after);
      return after;
    });
  }
  async auditClose(code: string,actor: string) {
    const current = await this.code(code);
    await this.audit(this.db,actor,"force_close",code,null,current,current);
  }
  async adminState() {
    const [sessions,fixed,reserved,audit] = await Promise.all([
      this.db.query("SELECT s.code,c.type,s.status,s.member_count,s.name,s.limit_amount,s.created_at,s.empty_since FROM voice_sessions s JOIN voice_codes c USING(code) WHERE s.status<>'CLOSED' ORDER BY s.created_at DESC LIMIT 900"),
      this.db.query('SELECT c.code,c.type,c.owner_user_id,c.created_at,c.last_used_at,u.name AS owner_name,u.public_number FROM voice_codes c LEFT JOIN auth_users u ON u.id=c.owner_user_id WHERE c.owner_user_id IS NOT NULL AND c.type IN (\'FIXED\',\'RESERVED\') ORDER BY c.code'),
      this.db.query('SELECT c.code,c.owner_user_id,u.name AS owner_name,u.public_number FROM voice_codes c LEFT JOIN auth_users u ON u.id=c.owner_user_id WHERE c.type=\'RESERVED\' ORDER BY c.code'),
      this.db.query("SELECT actor,action,code,target_user_id,created_at FROM voice_admin_audit ORDER BY created_at DESC LIMIT 100"),
    ]);
    return {sessions:sessions.rows,fixed:fixed.rows,reserved:reserved.rows,audit:audit.rows};
  }
}
