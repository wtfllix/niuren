import { beforeEach,describe,expect,it,vi } from "vitest";
import { NextRequest,NextResponse } from "next/server";
import { VoiceService } from "../../lib/voice/service";
import { VoiceError,NOT_FOUND,type VoiceSession } from "../../lib/voice/types";

const mocked=vi.hoisted(()=>({
  actor:{anonymousHash:"browser",manageTokenHash:"a".repeat(64),userId:null as string|null},
  create:vi.fn(),claim:vi.fn(),query:vi.fn(),join:vi.fn(),update:vi.fn(),close:vi.fn(),mine:vi.fn(),
  limit:vi.fn(),failed:vi.fn(),admin:vi.fn(),
}));
vi.mock("@/lib/comment-admin",()=>({getCommentAdminIdentity:mocked.admin}));
vi.mock("@/lib/voice/web",async importOriginal=>{
  const original=await importOriginal<typeof import("../../lib/voice/web")>();
  return {...original,
    voiceBody:async(r:NextRequest)=>JSON.parse(await r.text()),
    voiceContext:async()=>({actor:mocked.actor,limit:mocked.limit,failed:mocked.failed,credentialIsStored:async()=>false,attach:(r:NextResponse)=>r}),
    voiceService:()=>({
      createTemporary:mocked.create,claim:mocked.claim,query:mocked.query,join:mocked.join,update:mocked.update,
      close:mocked.close,mine:mocked.mine,publicRoom:VoiceService.prototype.publicRoom,
    }),
  };
});
import { GET as state,POST as create } from "../../app/api/voice/route";
import { POST as query } from "../../app/api/voice/query/route";
import { POST as fixed } from "../../app/api/voice/fixed/route";
import { POST as manage } from "../../app/api/voice/[code]/route";
import { GET as join } from "../../app/kook/join/[code]/route";
import { GET as legacyJoin } from "../../app/voice/join/[code]/route";
import { GET as adminGet,POST as adminPost } from "../../app/api/manage/voice/route";
const request=(body:unknown)=>new NextRequest("http://localhost:4185/api/voice",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
const session={code:"427",name:"🐮 牛棚 427",status:"ACTIVE",limit_amount:8,member_count:0,
  kook_channel_id:"secret-channel",kook_invite_url:"https://kook.top/secret-invite",kook_invite_code:"secret-invite"} as VoiceSession;
beforeEach(()=>{
  vi.clearAllMocks();vi.stubEnv("VOICE_ENABLED","true");mocked.actor.userId=null;
  vi.stubEnv("VOICE_TEST_MODE","false");
  mocked.create.mockResolvedValue(session);mocked.mine.mockResolvedValue({fixed:null,temporary:null});
  mocked.limit.mockResolvedValue(undefined);mocked.failed.mockResolvedValue(undefined);mocked.admin.mockResolvedValue(null);
});
describe("website API contracts",()=>{
  it.each([2,12])("accepts the capacity boundary %i through the settings API",async limit=>{
    mocked.update.mockResolvedValue({code:"427",limit});
    const response=await manage(request({action:"update",limit}),{params:Promise.resolve({code:"427"})});
    expect(response.status).toBe(200);expect(mocked.update).toHaveBeenCalledWith("427",mocked.actor,{name:undefined,limit});
  });
  it.each([0,1,13,99,1.5,"12",null])("rejects forged capacity %s without invoking the service",async limit=>{
    const response=await manage(request({action:"update",limit}),{params:Promise.resolve({code:"427"})});
    expect(response.status).toBe(400);expect(mocked.update).not.toHaveBeenCalled();
  });
  it("anonymous creation returns only public room fields",async()=>{
    const response=await create(request({action:"create-temporary"}));
    expect(response.status).toBe(201);
    const text=await response.text();expect(text).not.toMatch(/secret|kook|channel|invite|hash|token/);
    expect(JSON.parse(text)).toEqual({room:{code:"427",name:"🐮 牛棚 427",limit:8,members:0,active:true}});
    expect(mocked.create).toHaveBeenCalledWith(mocked.actor);
  });
  it("unknown, reserved and ended lookup all use the same public failure",async()=>{
    mocked.query.mockRejectedValue(new VoiceError(NOT_FOUND,404));
    const response=await query(request({code:"666"}));
    expect(response.status).toBe(404);expect(await response.json()).toEqual({error:NOT_FOUND});
    expect(mocked.failed).toHaveBeenCalledTimes(1);
  });
  it("query returns internal join path and never KOOK resources",async()=>{
    mocked.query.mockResolvedValue({ok:true,joinPath:"/kook/join/427"});
    expect(await (await query(request({code:"427"}))).json()).toEqual({ok:true,joinPath:"/kook/join/427"});
  });
  it("fixed claim is login protected and uses the server account identity",async()=>{
    expect((await fixed(request({action:"claim",code:"527"}))).status).toBe(401);
    mocked.actor.userId="a".repeat(64);mocked.claim.mockResolvedValue({code:"527"});
    expect((await fixed(request({action:"claim",code:"527"}))).status).toBe(200);
    expect(mocked.claim).toHaveBeenCalledWith("527",mocked.actor);
    expect((await fixed(request({action:"claim",code:"527",userId:"forged"}))).status).toBe(400);
  });
  it("management invokes capability validation rather than accepting the number as authority",async()=>{
    mocked.close.mockRejectedValue(new VoiceError("无权管理这个牛棚。",403));
    const response=await manage(request({action:"close"}),{params:Promise.resolve({code:"427"})});
    expect(response.status).toBe(403);expect(mocked.close).toHaveBeenCalledWith("427",mocked.actor);
  });
  it("join route validates server-side then redirects with no cache/referrer",async()=>{
    mocked.join.mockResolvedValue("https://kook.top/real-invite");
    const response=await join(new NextRequest("http://localhost:4185/kook/join/427"),{params:Promise.resolve({code:"427"})});
    expect(response.status).toBe(303);expect(response.headers.get("Location")).toBe("https://kook.top/real-invite");
    expect(response.headers.get("Cache-Control")).toContain("no-store");expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
  });
  it("join failure redirects to a uniform message with no internal status in URL",async()=>{
    mocked.join.mockRejectedValue(new VoiceError(NOT_FOUND,404));
    const response=await join(new NextRequest("http://localhost:4185/kook/join/666"),{params:Promise.resolve({code:"666"})});
    expect(response.headers.get("Location")).toBe("http://localhost:4185/kook?error=not-found");
    const old=await legacyJoin(new NextRequest("http://localhost:4185/voice/join/666"),{params:Promise.resolve({code:"666"})});
    expect(old.headers.get("Location")).toBe("http://localhost:4185/kook?error=not-found");
  });
  it("client preparation returns an official invite protocol without channel IDs or credentials",async()=>{
    mocked.join.mockResolvedValue("https://kook.top/real-invite");
    const response=await join(new NextRequest("http://localhost:4185/kook/join/427",{headers:{Accept:"application/json"}}),{params:Promise.resolve({code:"427"})});
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({inviteUrl:"https://kook.top/real-invite",clientUrl:"kook:///invite?code=real-invite"});
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(response.headers.get("Vary")).toBe("Accept");
    expect(mocked.limit).toHaveBeenCalledWith("join");
  });
  it("client preparation failures remain JSON and enforce the rate limit",async()=>{
    mocked.limit.mockRejectedValueOnce(new VoiceError("尝试过于频繁，请稍后再试。",429,15));
    const response=await join(new NextRequest("http://localhost:4185/kook/join/427",{headers:{Accept:"application/json"}}),{params:Promise.resolve({code:"427"})});
    expect(response.status).toBe(429);expect(response.headers.get("Retry-After")).toBe("15");
    expect(await response.json()).toEqual({error:"尝试过于频繁，请稍后再试。"});
    expect(mocked.join).not.toHaveBeenCalled();
  });
  it("client preparation does not produce a protocol link for an untrusted provider URL",async()=>{
    mocked.join.mockResolvedValue("https://kook.top.evil.example/secret");
    const response=await join(new NextRequest("http://localhost:4185/kook/join/427",{headers:{Accept:"application/json"}}),{params:Promise.resolve({code:"427"})});
    expect(response.status).toBe(503);expect(await response.text()).not.toContain("evil");
  });
  it("rate limits are 429 with Retry-After, not internal provider errors",async()=>{
    mocked.limit.mockRejectedValueOnce(new VoiceError("尝试过于频繁，请稍后再试。",429,15));
    const response=await query(request({code:"427"}));
    expect(response.status).toBe(429);expect(response.headers.get("Retry-After")).toBe("15");
    expect(mocked.query).not.toHaveBeenCalled();
  });
  it("all voice administration requires the existing admin identity",async()=>{
    expect((await adminGet(new NextRequest("http://localhost:4185/api/manage/voice"))).status).toBe(401);
    expect((await adminPost(request({action:"reserve",code:"666"}))).status).toBe(401);
  });
  it("disabled service doesn't expose private state or demand login",async()=>{
    vi.stubEnv("VOICE_ENABLED","false");
    const response=await state(new NextRequest("http://localhost:4185/api/voice"));
    expect(await response.json()).toEqual({enabled:false,loggedIn:false,fixed:null,temporary:null});
    expect(mocked.mine).not.toHaveBeenCalled();
  });
  it("production state remains disabled until Invite privacy acceptance",async()=>{
    vi.stubEnv("NODE_ENV","production");vi.stubEnv("VOICE_INVITE_SMOKE_VERIFIED","false");
    const response=await state(new NextRequest("https://niu123.net/api/voice"));
    expect((await response.json()).enabled).toBe(false);
    vi.stubEnv("NODE_ENV","test");
  });
  it("restricted test state exposes only the access gate before authentication",async()=>{
    vi.stubEnv("NODE_ENV","production");vi.stubEnv("VOICE_TEST_MODE","true");
    vi.stubEnv("VOICE_INVITE_SMOKE_VERIFIED","false");vi.stubEnv("VOICE_TEST_ACCESS_CODE","isolated-access-code-at-least-thirty-two");
    const response=await state(new NextRequest("https://niu123.net/api/voice"));
    expect(await response.json()).toEqual({enabled:false,loggedIn:false,fixed:null,temporary:null,testing:true});
    expect(mocked.mine).not.toHaveBeenCalled();vi.stubEnv("NODE_ENV","test");
  });
  it("failure counter database errors return a normalized service failure",async()=>{
    mocked.query.mockRejectedValue(new VoiceError(NOT_FOUND,404));mocked.failed.mockRejectedValue(new Error("database"));
    const response=await query(request({code:"666"}));expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("database");
  });
});
