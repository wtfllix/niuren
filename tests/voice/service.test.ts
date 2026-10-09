import { afterAll,beforeAll,beforeEach,describe,expect,it,vi } from "vitest";
import { mkdtemp,readFile,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import EmbeddedPostgres from "embedded-postgres";
import { Pool } from "pg";
import { fakeApi } from "./helpers";
import { loadVoiceConfig } from "../../lib/voice/config";
import { VoiceRepository } from "../../lib/voice/repository";
import { VoiceService } from "../../lib/voice/service";
import { VoiceEvents } from "../../lib/voice/events";
import { VoiceRateLimits } from "../../lib/voice/rate-limits";
import { manageTokenHash,newManageToken } from "../../lib/voice/secrets";
import { OPEN_VOICE_ALLOW,OPEN_VOICE_DENY,BOT_ALLOW } from "../../lib/voice/permissions";
import { KOOK_PERMISSION } from "../../lib/kook/permissions";
import { PRIVATE_DENY } from "../../lib/kook/permissions";
import { KookApiError } from "../../lib/kook/client";
import type { VoiceActor } from "../../lib/voice/types";

let cluster:EmbeddedPostgres;
let pool:Pool;
let directory:string;
const closed:Promise<void>[]=[];
const errors:unknown[]=[];
const userA="a".repeat(64),userB="b".repeat(64);
let repo:VoiceRepository,service:VoiceService,events:VoiceEvents;
let fake:ReturnType<typeof fakeApi>;
let now:Date;
let invitations:Map<string,{channel_id:string;url_code:string;url:string}>;
const config=loadVoiceConfig({KOOK_BOT_TOKEN:"test",KOOK_GUILD_ID:"100",KOOK_VOICE_CATEGORY_ID:"300",
  VOICE_ENABLED:"true",VOICE_INVITE_SMOKE_VERIFIED:"true"});
const actor=(userId:string|null=null):VoiceActor=>({anonymousHash:newManageToken(),manageTokenHash:manageTokenHash(newManageToken()),userId});
const create=(a:VoiceActor=actor())=>service.createTemporary(a);
beforeAll(async()=>{
  directory=await mkdtemp(join(tmpdir(),"voice-v1-test-"));
  const port=await new Promise<number>((resolve,reject)=>{
    const server=createServer();server.once("error",reject);server.listen(0,"127.0.0.1",()=>{
      const a=server.address();const n=typeof a==="object"&&a?a.port:0;server.close(()=>resolve(n));
    });
  });
  cluster=new EmbeddedPostgres({databaseDir:join(directory,"pg"),port,user:"postgres",password:"isolated-voice-test",
    persistent:false,postgresFlags:["-c","listen_addresses=127.0.0.1"],onLog:()=>{},onError:()=>{}});
  await cluster.initialise();await cluster.start();
  pool=new Pool({host:"127.0.0.1",port,user:"postgres",password:"isolated-voice-test",database:"postgres",max:15});
  pool.on("error",e=>errors.push(e));
  pool.on("connect",client=>{client.on("error",e=>errors.push(e));closed.push(new Promise(r=>client.once("end",r)));});
  await pool.query("CREATE TABLE auth_users(id TEXT PRIMARY KEY,name TEXT NOT NULL DEFAULT 'fixture',banned BOOLEAN NOT NULL DEFAULT FALSE,public_number INTEGER UNIQUE)");
  await pool.query(await readFile("deploy/postgres/034-voice-codes-and-sessions.sql","utf8"));
},60_000);
afterAll(async()=>{
  await pool?.end();await Promise.all(closed);await cluster?.stop();
  if(directory)await rm(directory,{recursive:true,force:true});
  expect(errors).toEqual([]);
});
beforeEach(async()=>{
  await pool.query("TRUNCATE voice_admin_audit,voice_worker_events,voice_sessions,voice_request_limits");
  await pool.query("DELETE FROM voice_codes");
  await pool.query("DELETE FROM auth_users");
  await pool.query("INSERT INTO voice_codes(code,type,status) SELECT n::text,'TEMPORARY','AVAILABLE' FROM generate_series(100,999)n");
  await pool.query("INSERT INTO auth_users(id,public_number) VALUES($1,2600100),($2,2600101)",[userA,userB]);
  repo=new VoiceRepository(pool);fake=fakeApi();now=new Date("2026-10-09T00:00:00Z");
  invitations=new Map();let inviteSequence=0;
  vi.spyOn(fake.api,"inviteCreate").mockImplementation(async channel=>{
    const url_code="invite"+ ++inviteSequence,url="https://kook.top/"+url_code;
    invitations.set(url_code,{channel_id:channel,url_code,url});return {url};
  });
  vi.spyOn(fake.api,"inviteList").mockImplementation(async()=>({items:[...invitations.values()],meta:{page_total:1}}));
  vi.spyOn(fake.api,"inviteDelete").mockImplementation(async code=>{invitations.delete(code);return {};});
  vi.mocked(fake.api.channelDelete).mockImplementation(async id=>{
    fake.channels.delete(id);fake.permissions.delete(id);
    for(const [key,invite] of invitations)if(invite.channel_id===id)invitations.delete(key);
    return {};
  });
  service=new VoiceService(repo,fake.api,{...config},"999",()=>now);
  events=new VoiceEvents(service);
});
describe("number allocation and ownership",()=>{
  it("anonymous creation needs no website account and keeps credentials hashed",async()=>{
    const a=actor(),s=await create(a);
    expect(s.status).toBe("ACTIVE");
    const c=await repo.code(s.code);
    expect(c?.owner_user_id).toBeNull();expect(c?.manage_token_hash).toBe(a.manageTokenHash);
    expect(c?.code).toMatch(/^[1-9]\d{2}$/);
    expect(JSON.stringify(service.publicRoom(s))).not.toMatch(/kook|token|channel|invite|hash/);
  });
  it("concurrent anonymous callers receive unique temporary numbers",async()=>{
    const sessions=await Promise.all(Array.from({length:15},()=>create()));
    expect(new Set(sessions.map(s=>s.code)).size).toBe(15);
    expect(fake.api.channelCreate).toHaveBeenCalledTimes(15);
  });
  it("same browser has one active temporary and same capability request is idempotent",async()=>{
    const a=actor();
    const rooms=await Promise.all([create(a),create(a),create(a)]);
    expect(new Set(rooms.map(s=>s.id)).size).toBe(1);
    await expect(create({...a,manageTokenHash:manageTokenHash(newManageToken())})).rejects.toMatchObject({status:409});
    expect(fake.api.channelCreate).toHaveBeenCalledTimes(1);
  });
  it("FIXED and RESERVED never enter the temporary pool; exhausted pools return 503",async()=>{
    await service.claim("527",actor(userA));await service.adminReserve("666","admin");
    await pool.query("UPDATE voice_codes SET status='RESERVED',type='RESERVED' WHERE type='TEMPORARY' AND code<>'427'");
    const s=await create();expect(s.code).toBe("427");
    await expect(create()).rejects.toMatchObject({status:503});
    expect(fake.api.channelCreate).toHaveBeenCalledTimes(1);
  });
  it("temporary releases after close and can be reused",async()=>{
    await pool.query("UPDATE voice_codes SET status='RESERVED',type='RESERVED' WHERE code<>'427'");
    const a=actor(),s=await create(a);await service.close(s.code,a);
    expect((await repo.code("427"))?.status).toBe("AVAILABLE");
    const next=await create();expect(next.code).toBe("427");expect(next.id).not.toBe(s.id);
  });
  it("fixed claiming requires a website login and one number per account",async()=>{
    await expect(service.claim("527",actor())).rejects.toMatchObject({status:401});
    await service.claim("527",actor(userA));
    await expect(service.claim("528",actor(userA))).rejects.toThrow("已拥有");
    expect((await repo.fixed(userA))?.code).toBe("527");
    await expect(service.claim("0527",actor(userB))).rejects.toThrow("100");
  });
  it("two concurrent users cannot claim the same fixed number",async()=>{
    const outcomes=await Promise.allSettled([service.claim("527",actor(userA)),service.claim("527",actor(userB))]);
    expect(outcomes.filter(o=>o.status==="fulfilled")).toHaveLength(1);
    expect((await repo.code("527"))?.type).toBe("FIXED");
  });
  it("concurrent claims for one account are constrained by the unique index",async()=>{
    const outcomes=await Promise.allSettled([service.claim("527",actor(userA)),service.claim("528",actor(userA))]);
    expect(outcomes.filter(o=>o.status==="fulfilled")).toHaveLength(1);
    expect((await pool.query("SELECT * FROM voice_codes WHERE owner_user_id=$1",[userA])).rowCount).toBe(1);
  });
  it("reserved claim has only the generic unavailable message",async()=>{
    await service.adminReserve("666","admin");
    await expect(service.claim("666",actor(userA))).rejects.toThrow("该号码暂不可领取");
  });
  it("ten concurrent fixed joins start one channel and one Invite",async()=>{
    await service.claim("527",actor(userA));
    expect(fake.api.channelCreate).not.toHaveBeenCalled();
    const urls=await Promise.all(Array.from({length:10},()=>service.join("527")));
    expect(new Set(urls).size).toBe(1);expect(fake.api.channelCreate).toHaveBeenCalledTimes(1);
    expect(fake.api.inviteCreate).toHaveBeenCalledTimes(1);
  });
  it("fixed close preserves ownership and a later join creates a new session",async()=>{
    const a=actor(userA);await service.claim("527",a);await service.join("527");
    const old=await repo.session("527");await service.close("527",a);
    expect((await repo.code("527"))?.owner_user_id).toBe(userA);
    await service.join("527");expect((await repo.session("527"))?.id).not.toBe(old?.id);
  });
  it("global active-session cap blocks creation and releases the unused temp number",async()=>{
    service.config.KOOK_VOICE_MAX_ACTIVE_SESSIONS=1;
    await create();
    await expect(create()).rejects.toMatchObject({status:503});
    expect((await pool.query("SELECT code FROM voice_codes WHERE type='TEMPORARY' AND status='ALLOCATED'")).rowCount).toBe(1);
  });
});
describe("capabilities and private KOOK resources",()=>{
  it("upgrades a tracked legacy room in place and keeps its channel and Invite",async()=>{
    const s=await create(),p=fake.permissions.get(s.kook_channel_id!)!;
    p.permission_overwrites[0]={role_id:0,allow:OPEN_VOICE_ALLOW&~(KOOK_PERMISSION.VIEW_CHANNEL | KOOK_PERMISSION.VOICE_CONNECT | KOOK_PERMISSION.CREATE_INVITE),deny:PRIVATE_DENY};
    p.permission_users[0].allow=BOT_ALLOW&~KOOK_PERMISSION.CREATE_INVITE;
    const url=await service.join(s.code);
    expect(url).toBe(s.kook_invite_url);
    expect(fake.api.channelCreate).toHaveBeenCalledTimes(1);expect(fake.api.inviteCreate).toHaveBeenCalledTimes(1);
    expect(p.permission_overwrites[0]).toMatchObject({allow:OPEN_VOICE_ALLOW,deny:OPEN_VOICE_DENY});
    await service.reconcile();expect((await repo.session(s.code))?.status).toBe("ACTIVE");
  });
  it("upgrades the failed invitation-only policy without replacing the channel",async()=>{
    const s=await create(),p=fake.permissions.get(s.kook_channel_id!)!;
    p.permission_overwrites[0]={role_id:0,allow:OPEN_VOICE_ALLOW&~(KOOK_PERMISSION.VOICE_CONNECT | KOOK_PERMISSION.CREATE_INVITE),deny:KOOK_PERMISSION.VOICE_CONNECT | KOOK_PERMISSION.CREATE_INVITE};
    await service.reconcile();
    expect((await repo.session(s.code))?.status).toBe("ACTIVE");
    expect(p.permission_overwrites[0]).toMatchObject({allow:OPEN_VOICE_ALLOW,deny:OPEN_VOICE_DENY});
    expect(fake.api.channelDelete).not.toHaveBeenCalled();
    expect(fake.api.channelCreate).toHaveBeenCalledTimes(1);
  });
  it("closes an unsafe room instead of upgrading arbitrary permission overrides",async()=>{
    const s=await create(),p=fake.permissions.get(s.kook_channel_id!)!;
    p.permission_overwrites.push({role_id:123,allow:KOOK_PERMISSION.MANAGE_CHANNEL,deny:0});
    await service.reconcile();expect(await repo.session(s.code)).toBeNull();
    expect(fake.api.channelDelete).toHaveBeenCalledWith(s.kook_channel_id);
  });
  it("failed legacy permission upgrade closes only the recorded channel",async()=>{
    const s=await create(),p=fake.permissions.get(s.kook_channel_id!)!;
    p.permission_overwrites[0]={role_id:0,allow:OPEN_VOICE_ALLOW&~(KOOK_PERMISSION.VIEW_CHANNEL | KOOK_PERMISSION.VOICE_CONNECT | KOOK_PERMISSION.CREATE_INVITE),deny:PRIVATE_DENY};
    p.permission_users[0].allow=BOT_ALLOW&~KOOK_PERMISSION.CREATE_INVITE;
    vi.mocked(fake.api.roleUpdate).mockRejectedValueOnce(new Error("upgrade"));
    await service.reconcile();expect(await repo.session(s.code)).toBeNull();
    expect(fake.api.channelDelete).toHaveBeenCalledTimes(1);expect(fake.api.channelDelete).toHaveBeenCalledWith(s.kook_channel_id);
    expect(fake.channels.has("300")).toBe(true);
  });
  it.each([2,12])("accepts capacity boundary %i and persists it in KOOK and PostgreSQL",async limit=>{
    const owner=actor(),s=await create(owner);
    await service.update(s.code,owner,{limit});
    expect(fake.api.channelUpdate).toHaveBeenCalledWith({channel_id:s.kook_channel_id,limit_amount:limit});
    expect((await repo.session(s.code))?.limit_amount).toBe(limit);
  });
  it.each([0,1,13,1.5,NaN,Infinity])("rejects invalid capacity %s before calling KOOK",async limit=>{
    const owner=actor(),s=await create(owner);
    await expect(service.update(s.code,owner,{limit})).rejects.toMatchObject({status:400});
    expect(fake.api.channelUpdate).not.toHaveBeenCalled();
    expect((await repo.session(s.code))?.limit_amount).toBe(8);
  });
  it("room number, missing token and wrong token cannot manage an anonymous room",async()=>{
    const owner=actor(),s=await create(owner);
    for(const a of [actor(),{...owner,manageTokenHash:null},{...owner,manageTokenHash:s.code}]){
      await expect(service.close(s.code,a)).rejects.toMatchObject({status:403});
      await expect(service.update(s.code,a,{name:"bad"})).rejects.toMatchObject({status:403});
    }
    await service.update(s.code,owner,{name:"朋友\n聊天",limit:6});
    expect((await repo.session(s.code))?.name).toBe("🐮 朋友聊天");
  });
  it("unrelated logged-in account cannot manage a fixed session",async()=>{
    await service.claim("527",actor(userA));await service.join("527");
    await expect(service.close("527",actor(userB))).rejects.toMatchObject({status:403});
  });
  it("normal members can view, connect, speak and create Invites in the open room",async()=>{
    const s=await create(),p=fake.permissions.get(s.kook_channel_id!)!;
    expect(fake.api.channelCreate).toHaveBeenCalledWith(expect.objectContaining({type:2,parent_id:"300",limit_amount:8}));
    expect(p.permission_overwrites.find(r=>String(r.role_id)==="0")).toMatchObject({deny:OPEN_VOICE_DENY,allow:OPEN_VOICE_ALLOW});
    expect(p.permission_users).toEqual([{user:{id:"999"},allow:BOT_ALLOW,deny:0}]);
    expect(fake.api.inviteCreate).toHaveBeenCalledWith(s.kook_channel_id);
  });
  it("permission failure compensates channel and number",async()=>{
    vi.mocked(fake.api.roleUpdate).mockRejectedValueOnce(new Error("permissions"));
    await expect(create()).rejects.toMatchObject({status:503});
    expect(fake.api.channelDelete).toHaveBeenCalledTimes(1);expect(await repo.live("100")).toHaveLength(0);
    expect((await pool.query("SELECT code FROM voice_codes WHERE status='ALLOCATED'")).rowCount).toBe(0);
  });
  it("Invite creation failure compensates a successfully restricted channel",async()=>{
    vi.mocked(fake.api.inviteCreate).mockRejectedValueOnce(new Error("invite"));
    await expect(create()).rejects.toMatchObject({status:503});
    expect(fake.api.channelDelete).toHaveBeenCalledTimes(1);expect(await repo.live("100")).toHaveLength(0);
  });
  it("rollback still deletes channel when Invite listing is temporarily unavailable",async()=>{
    vi.mocked(fake.api.inviteCreate).mockRejectedValueOnce(new Error("invite"));
    vi.mocked(fake.api.inviteList).mockRejectedValueOnce(new Error("list"));
    await expect(create()).rejects.toThrow();
    expect(fake.api.channelDelete).toHaveBeenCalledTimes(1);
  });
  it("ambiguous create remains quarantined rather than deleting unknown channels",async()=>{
    vi.mocked(fake.api.channelCreate).mockRejectedValueOnce(new KookApiError(-1,0,true));
    await expect(create()).rejects.toThrow();
    await service.reconcile();
    expect((await repo.live("100"))[0]).toMatchObject({status:"CREATING",creation_uncertain:true,kook_channel_id:null});
    expect(fake.api.channelDelete).not.toHaveBeenCalled();
  });
  it("Invite deletion failure still attempts known channel deletion",async()=>{
    const a=actor(),s=await create(a);
    vi.mocked(fake.api.inviteDelete).mockRejectedValueOnce(new Error("delete invite"));
    await service.close(s.code,a);
    expect(fake.api.channelDelete).toHaveBeenCalledWith(s.kook_channel_id);
    expect(invitations.size).toBe(0);
  });
  it("failed channel delete stays CLOSING, then reconcile finishes idempotently",async()=>{
    const a=actor(),s=await create(a);
    vi.mocked(fake.api.channelDelete).mockRejectedValueOnce(new Error("delete"));
    await expect(service.close(s.code,a)).rejects.toThrow();
    expect((await repo.session(s.code))?.status).toBe("CLOSING");
    await service.reconcile();expect(await repo.session(s.code)).toBeNull();
  });
  it("production Invite smoke gate prevents resources before forced privacy acceptance",async()=>{
    const gated=new VoiceService(repo,fake.api,{...config,VOICE_INVITE_SMOKE_VERIFIED:"false"},"999",()=>now,true);
    await expect(gated.createTemporary(actor())).rejects.toMatchObject({status:503});
    expect(fake.api.channelCreate).not.toHaveBeenCalled();
  });
});
describe("worker occupancy and lifecycle",()=>{
  const event=(channel:string,type:string,id="event",user="1")=>({
    type:255,target_id:"100",msg_id:id,extra:{type,body:{channel_id:channel,user_id:user,joined_at:now.getTime()}},
  });
  it("never-used timeout closes session and releases temp at 15 minutes",async()=>{
    const s=await create();now=new Date(now.getTime()+14*60_000);await service.cleanup();
    expect((await repo.session(s.code))?.status).toBe("ACTIVE");
    now=new Date(now.getTime()+60_000);await service.cleanup();
    expect(await repo.session(s.code)).toBeNull();expect((await repo.code(s.code))?.status).toBe("AVAILABLE");
  });
  it("unused fixed session closes but permanent code remains",async()=>{
    await service.claim("527",actor(userA));await service.join("527");
    now=new Date(now.getTime()+15*60_000);await service.cleanup();
    expect(await repo.session("527")).toBeNull();expect((await repo.fixed(userA))?.code).toBe("527");
  });
  it("joined event is durable/idempotent across handler instances and clears empty_since",async()=>{
    const s=await create();s.first_joined_at=now;s.empty_since=now;await repo.save(s);
    await events.handle(event(s.kook_channel_id!,"joined_channel"));
    await new VoiceEvents(service).handle(event(s.kook_channel_id!,"joined_channel"));
    expect((await repo.session(s.code))?.member_count).toBe(1);expect((await repo.session(s.code))?.empty_since).toBeNull();
  });
  it("exit uses authoritative user-list rather than blindly decrementing duplicates",async()=>{
    const s=await create();await events.handle(event(s.kook_channel_id!,"joined_channel"));
    fake.occupants.set(s.kook_channel_id!,[{id:"2"}]);
    await events.handle(event(s.kook_channel_id!,"exited_channel","exit"));await events.handle(event(s.kook_channel_id!,"exited_channel","exit"));
    expect((await repo.session(s.code))?.member_count).toBe(1);expect((await repo.session(s.code))?.empty_since).toBeNull();
    fake.occupants.set(s.kook_channel_id!,[]);await events.handle(event(s.kook_channel_id!,"exited_channel","exit2"));
    expect((await repo.session(s.code))?.empty_since).toEqual(now);
  });
  it("used empty session closes after 10 continuous minutes, not creation age",async()=>{
    const s=await create();now=new Date(now.getTime()+30*60_000);
    fake.occupants.set(s.kook_channel_id!,[{id:"1"}]);await service.cleanup();
    fake.occupants.set(s.kook_channel_id!,[]);await events.handle(event(s.kook_channel_id!,"exited_channel"));
    now=new Date(now.getTime()+9*60_000);await service.cleanup();expect(await repo.session(s.code)).not.toBeNull();
    now=new Date(now.getTime()+60_000);await service.cleanup();expect(await repo.session(s.code)).toBeNull();
  });
  it("returning users reset empty timer and failed occupancy requests never cause deletion",async()=>{
    const s=await create();fake.occupants.set(s.kook_channel_id!,[{id:"1"}]);await service.cleanup();
    fake.occupants.set(s.kook_channel_id!,[]);await service.cleanup();
    now=new Date(now.getTime()+10*60_000);
    vi.mocked(fake.api.channelUsers).mockRejectedValueOnce(new Error("network"));await service.cleanup();
    expect((await repo.session(s.code))?.empty_since).toBeNull();expect(fake.api.channelDelete).not.toHaveBeenCalled();
    fake.occupants.set(s.kook_channel_id!,[{id:"1"}]);await service.cleanup();expect((await repo.session(s.code))?.empty_since).toBeNull();
  });
  it("last recheck saves a room rejoined immediately before deletion",async()=>{
    const s=await create();s.first_joined_at=now;s.empty_since=now;await repo.save(s);
    now=new Date(now.getTime()+10*60_000);
    vi.mocked(fake.api.channelUsers).mockResolvedValueOnce([]).mockResolvedValueOnce([{id:"1"}]);
    await service.cleanup();expect(fake.api.channelDelete).not.toHaveBeenCalled();
  });
  it("restart verifies channel/Invite/members and resets unobserved downtime",async()=>{
    const s=await create();s.first_joined_at=now;s.empty_since=now;await repo.save(s);
    now=new Date(now.getTime()+60*60_000);await service.reconcile(true);
    expect((await repo.session(s.code))?.status).toBe("ACTIVE");
    expect((await repo.session(s.code))?.empty_since).toEqual(now);
    expect(fake.api.channelDelete).not.toHaveBeenCalled();
  });
  it("reconcile replaces expired Invite without duplicating channels",async()=>{
    const s=await create();invitations.clear();await service.reconcile();
    expect((await repo.session(s.code))?.kook_invite_code).not.toBe(s.kook_invite_code);
    expect(fake.api.channelCreate).toHaveBeenCalledTimes(1);expect(fake.api.inviteCreate).toHaveBeenCalledTimes(2);
  });
  it("join revalidates stale Invites and regenerates without creating another channel",async()=>{
    const s=await create();invitations.clear();now=new Date(now.getTime()+60_000);
    const url=await service.join(s.code);
    expect(url).not.toBe(s.kook_invite_url);
    expect(fake.api.channelCreate).toHaveBeenCalledTimes(1);expect(fake.api.inviteCreate).toHaveBeenCalledTimes(2);
  });
  it("deleted website accounts close sessions and release fixed codes while retaining reserved designation",async()=>{
    await service.claim("527",actor(userA));await service.join("527");
    await service.adminReserve("666","admin");await service.adminAssign("666",userB,"admin",false);
    await pool.query("DELETE FROM auth_users");await service.reconcile();
    expect(await repo.session("527")).toBeNull();
    expect(await repo.code("527")).toMatchObject({type:"TEMPORARY",status:"AVAILABLE",owner_user_id:null});
    expect(await repo.code("666")).toMatchObject({type:"RESERVED",status:"RESERVED",owner_user_id:null});
  });
  it("restart recovers an abandoned allocated code while preserving fresh preparations",async()=>{
    const abandoned=await repo.allocateTemporary("abandoned",manageTokenHash(newManageToken())!);
    const fresh=await repo.allocateTemporary("fresh",manageTokenHash(newManageToken())!);
    await pool.query("UPDATE voice_codes SET updated_at=$2 WHERE code=$1",[abandoned.code,new Date(now.getTime()-15*60_000)]);
    await pool.query("UPDATE voice_codes SET updated_at=$2 WHERE code=$1",[fresh.code,now]);
    await service.reconcile();
    expect((await repo.code(abandoned.code))?.status).toBe("AVAILABLE");
    expect((await repo.code(fresh.code))?.status).toBe("ALLOCATED");
    expect(fake.api.channelDelete).not.toHaveBeenCalled();
  });
  it("externally deleted channel closes session; unknown category channels are untouched",async()=>{
    const s=await create();fake.channels.delete(s.kook_channel_id!);
    fake.channels.set("777",{id:"777",guild_id:"100",parent_id:"300",type:2,is_category:false});
    await events.handle({type:255,target_id:"100",msg_id:"delete",extra:{type:"deleted_channel",body:{id:s.kook_channel_id}}});
    expect(await repo.session(s.code)).toBeNull();expect(fake.channels.has("777")).toBe(true);
  });
  it("chat and Card events have no creation route in the website worker",async()=>{
    await events.handle({type:9,target_id:"200",extra:{mention:["999"]}});
    await events.handle({type:255,target_id:"100",extra:{type:"message_btn_click",body:{value:"voice_room:create"}}});
    expect(fake.api.channelCreate).not.toHaveBeenCalled();
  });
});
describe("reserved administration and anti-enumeration",()=>{
  it("reserve/unreserve are auditable; assignment requires explicit replacement",async()=>{
    await service.claim("527",actor(userA));await service.adminReserve("666","admin");
    await expect(service.adminAssign("666",userA,"admin",false)).rejects.toThrow("明确选择");
    await service.adminAssign("666",userA,"admin",true);
    expect((await repo.fixed(userA))?.code).toBe("666");expect((await repo.code("527"))?.status).toBe("AVAILABLE");
    expect((await pool.query("SELECT action FROM voice_admin_audit")).rows.map(r=>r.action)).toContain("assign_replace");
    await service.adminReserve("666","admin",true);expect((await repo.code("666"))?.type).toBe("FIXED");
  });
  it("reserved replacement closes previous fixed session before changing ownership",async()=>{
    await service.claim("527",actor(userA));await service.join("527");await service.adminReserve("888","admin");
    await service.adminAssign("888",userA,"admin",true);
    expect(await repo.session("527")).toBeNull();expect((await repo.fixed(userA))?.code).toBe("888");
  });
  it("invalid or occupied replacements leave the user's active fixed room intact",async()=>{
    await service.claim("527",actor(userA));await service.join("527");
    await expect(service.adminAssign("888",userA,"admin",true)).rejects.toThrow("预留号码");
    await service.adminReserve("666","admin");await service.adminAssign("666",userB,"admin",false);
    await expect(service.adminAssign("666",userA,"admin",true)).rejects.toThrow("已有归属");
    expect((await repo.session("527"))?.status).toBe("ACTIVE");expect(fake.api.channelDelete).not.toHaveBeenCalled();
  });
  it("admin cannot reserve occupied temp and force-close writes an audit request",async()=>{
    const s=await create();await expect(service.adminReserve(s.code,"admin")).rejects.toThrow("占用");
    await service.adminClose(s.code,"admin");expect(await repo.session(s.code)).toBeNull();
    expect((await pool.query("SELECT action FROM voice_admin_audit")).rows[0].action).toBe("force_close");
  });
  it("missing, reserved, closed and invalid codes have the same lookup message",async()=>{
    await service.adminReserve("666","admin");
    await pool.query("DELETE FROM voice_codes WHERE code='427'");
    for(const code of ["427","666","100","000","abc"])await expect(service.query(code)).rejects.toThrow("未找到有效牛棚");
  });
  it("persistent browser limits block errors while shared IP allows other browsers",async()=>{
    const limits=new VoiceRateLimits(pool,"test-secret-more-than-thirty-two-characters");
    for(let i=0;i<6;i++){await limits.consume("join","campus","browser-a");await limits.failed("campus","browser-a");}
    await expect(new VoiceRateLimits(pool,"test-secret-more-than-thirty-two-characters").consume("join","campus","browser-a")).rejects.toMatchObject({status:429});
    await expect(limits.consume("join","campus","browser-b")).resolves.toBeUndefined();
    for(let i=0;i<2;i++)await limits.consume("create","campus","browser-c");
    await expect(limits.consume("create","campus","browser-c")).rejects.toMatchObject({status:429});
  });
});
