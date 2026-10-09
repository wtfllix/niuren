import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import { NextRequest,NextResponse } from "next/server";
import { VOICE_TEST_COOKIE,voiceTestCodeMatches,voiceTestAuthorized,attachVoiceTestCookie,voiceRuntimeEnabled } from "../../lib/voice/access";
import { voiceContext } from "../../lib/voice/web";
vi.mock("@/lib/database",()=>({getDatabasePool:()=>null}));
vi.mock("@/lib/account-server",()=>({accountSession:vi.fn()}));
const code="isolated-test-access-code-more-than-thirty-two";
const request=(value:string)=>new NextRequest("https://niu123.net/kook",{headers:{Cookie:VOICE_TEST_COOKIE+"="+value}});
beforeEach(()=>{
  vi.stubEnv("NODE_ENV","production");vi.stubEnv("VOICE_ENABLED","true");
  vi.stubEnv("VOICE_TEST_MODE","true");vi.stubEnv("VOICE_TEST_ACCESS_CODE",code);vi.stubEnv("VOICE_INVITE_SMOKE_VERIFIED","false");
});
afterEach(()=>vi.unstubAllEnvs());
describe("restricted online voice testing",()=>{
  it("keeps public opening gated but permits explicitly configured restricted testing",()=>{
    expect(voiceRuntimeEnabled()).toBe(true);
    vi.stubEnv("VOICE_TEST_MODE","false");expect(voiceRuntimeEnabled()).toBe(false);
    vi.stubEnv("VOICE_TEST_MODE","true");vi.stubEnv("VOICE_TEST_ACCESS_CODE","weak");expect(voiceRuntimeEnabled()).toBe(false);
  });
  it("issues a secure HttpOnly signed eight-hour cookie without embedding the access code",()=>{
    const now=Date.now(),r=attachVoiceTestCookie(NextResponse.json({ok:true}),now);
    const value=r.cookies.get(VOICE_TEST_COOKIE)!.value;
    expect(value).not.toContain(code);
    for (const flag of ["HttpOnly","Secure","SameSite=lax"]) expect(r.headers.get("Set-Cookie")).toContain(flag);
    expect(voiceTestAuthorized(request(value),now+1)).toBe(true);
    expect(voiceTestAuthorized(request(value),now+8*3600_000)).toBe(false);
  });
  it("rejects forged, malformed and rotated-code sessions",()=>{
    const now=Date.now(),value=attachVoiceTestCookie(NextResponse.json({}),now).cookies.get(VOICE_TEST_COOKIE)!.value;
    expect(voiceTestAuthorized(request(code),now)).toBe(false);
    expect(voiceTestAuthorized(request(value.slice(0,-1)+"!"),now)).toBe(false);
    vi.stubEnv("VOICE_TEST_ACCESS_CODE",code+"rotated");expect(voiceTestAuthorized(request(value),now)).toBe(false);
  });
  it("a code or forged browser cookie cannot bypass the server API gate",async()=>{
    expect(voiceTestCodeMatches("wrong")).toBe(false);expect(voiceTestCodeMatches(code)).toBe(true);
    await expect(voiceContext(request(code))).rejects.toMatchObject({status:403});
  });
});
