import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import { NextRequest,NextResponse } from "next/server";
import { newManageToken,manageTokenHash } from "../../lib/voice/secrets";
const mocks=vi.hoisted(()=>({query:vi.fn(),session:vi.fn()}));
vi.mock("@/lib/database",()=>({getDatabasePool:()=>({query:mocks.query})}));
vi.mock("@/lib/account-server",()=>({accountSession:mocks.session}));
import { MANAGE_COOKIE,voiceContext,voiceBody } from "../../lib/voice/web";
beforeEach(()=>{
  vi.stubEnv("NODE_ENV","test");vi.stubEnv("RATING_COOKIE_SECRET","independent-cookie-secret-more-than-32-characters");
  vi.stubEnv("KOOK_BOT_TOKEN","isolated-test");vi.stubEnv("KOOK_GUILD_ID","100");vi.stubEnv("KOOK_VOICE_CATEGORY_ID","300");
  mocks.session.mockResolvedValue(null);mocks.query.mockResolvedValue({rows:[]});
});
afterEach(()=>vi.unstubAllEnvs());
describe("anonymous browser management cookie",()=>{
  it("uses a separate random HttpOnly Lax cookie, returning only hash to service",async()=>{
    const ctx=await voiceContext(new NextRequest("http://localhost:4185/api/voice"),true);
    const response=ctx.attach(NextResponse.json({ok:true}));
    const cookie=response.cookies.get(MANAGE_COOKIE)!;
    expect(cookie.value).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(ctx.actor.manageTokenHash).toBe(manageTokenHash(cookie.value));
    expect(ctx.actor.manageTokenHash).not.toBe(cookie.value);
    expect(response.headers.get("Set-Cookie")).toMatch(/HttpOnly/);
    expect(response.headers.get("Set-Cookie")).toMatch(/SameSite=lax/i);
    expect(response.headers.get("Set-Cookie")).not.toContain("Secure");
  });
  it("sets Secure in production and never derives management authority from code",async()=>{
    vi.stubEnv("NODE_ENV","production");
    const ctx=await voiceContext(new NextRequest("https://niu123.net/api/voice"),true);
    const response=ctx.attach(NextResponse.json({ok:true}));
    expect(response.headers.get("Set-Cookie")).toContain("Secure");
    expect(manageTokenHash("427")).toBeNull();
    expect(manageTokenHash(newManageToken())).toHaveLength(64);
  });
  it("management without a valid cookie has no capability",async()=>{
    const ctx=await voiceContext(new NextRequest("http://localhost:4185/api/voice",{headers:{Cookie:MANAGE_COOKIE+"=427"}}));
    expect(ctx.actor.manageTokenHash).toBeNull();
    expect(ctx.attach(NextResponse.json({ok:true})).cookies.get(MANAGE_COOKIE)).toBeUndefined();
  });
  it("a losing create response cannot overwrite the successful request's cookie",async()=>{
    const winner=await voiceContext(new NextRequest("http://localhost:4185/api/voice"),true);
    const loser=await voiceContext(new NextRequest("http://localhost:4185/api/voice"),true);
    const successful=winner.attach(NextResponse.json({ok:true},{status:201}));
    const failed=loser.attach(NextResponse.json({error:"conflict"},{status:409}));
    expect(successful.cookies.get(MANAGE_COOKIE)).toBeDefined();
    expect(failed.cookies.get(MANAGE_COOKIE)).toBeUndefined();
    expect(await loser.credentialIsStored()).toBe(false);
  });
  it("a quarantined persisted create can preserve its exact capability on failure",async()=>{
    const ctx=await voiceContext(new NextRequest("http://localhost:4185/api/voice"),true);
    mocks.query.mockResolvedValueOnce({rows:[{manage_token_hash:ctx.actor.manageTokenHash}]});
    const stored=await ctx.credentialIsStored();
    expect(stored).toBe(true);
    expect(ctx.attach(NextResponse.json({error:"unavailable"},{status:503}),stored).cookies.get(MANAGE_COOKIE)).toBeDefined();
  });
  it("rejects cross-site mutation requests before reading credentials",async()=>{
    const r=new NextRequest("http://localhost:4185/api/voice",{method:"POST",headers:{Origin:"https://attacker.example","Content-Type":"application/json"},body:'{"action":"close"}'});
    await expect(voiceBody(r)).rejects.toMatchObject({status:403});
  });
});
