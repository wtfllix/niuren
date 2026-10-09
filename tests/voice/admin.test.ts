import { beforeEach,describe,expect,it,vi } from "vitest";
const verify=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/comment-admin",()=>({getCommentAdminIdentity:verify}));
import { getVoiceAdminIdentity } from "../../lib/voice/admin";
beforeEach(()=>{vi.clearAllMocks();verify.mockImplementation(async(h:Headers)=>h.get("cf-access-jwt-assertion")==="trusted.jwt.signature"?{email:"admin@niu123.net"}:null);});
describe("voice management reuses Access validation",()=>{
  it("an existing Access cookie must still pass issuer, audience and admin verification",async()=>{
    const h=new Headers({Cookie:"CF_Authorization=trusted.jwt.signature"});
    expect(await getVoiceAdminIdentity(h)).toEqual({email:"admin@niu123.net"});
    expect(verify.mock.calls[1][0].get("cf-access-jwt-assertion")).toBe("trusted.jwt.signature");
  });
  it("forged or wrong-audience cookies never grant access",async()=>{
    expect(await getVoiceAdminIdentity(new Headers({Cookie:"CF_Authorization=forged.jwt.signature"}))).toBeNull();
    expect(verify).toHaveBeenCalledTimes(2);
  });
  it("malformed cookies and website login/test cookies cannot become Access assertions",async()=>{
    for(const cookie of ["CF_Authorization=%0D%0Aforged","niuren_voice_test=trusted.jwt.signature","better-auth.session_token=trusted.jwt.signature"]){
      verify.mockClear();expect(await getVoiceAdminIdentity(new Headers({Cookie:cookie}))).toBeNull();expect(verify).toHaveBeenCalledTimes(1);
    }
  });
  it("an invalid explicit edge assertion cannot fall back to a different cookie identity",async()=>{
    expect(await getVoiceAdminIdentity(new Headers({"cf-access-jwt-assertion":"invalid",Cookie:"CF_Authorization=trusted.jwt.signature"}))).toBeNull();
    expect(verify).toHaveBeenCalledTimes(1);
  });
});
