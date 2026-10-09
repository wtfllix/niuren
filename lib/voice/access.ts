import { createHash,createHmac,randomBytes,timingSafeEqual } from "node:crypto";
import type { NextRequest,NextResponse } from "next/server.js";
export const VOICE_TEST_COOKIE="niuren_voice_test";
const AGE=8*60*60;
type Settings={VOICE_ENABLED?:string;VOICE_TEST_MODE?:string;VOICE_TEST_ACCESS_CODE?:string;VOICE_INVITE_SMOKE_VERIFIED?:string;[key:string]:unknown};
export function voiceTestConfigured(env:Settings=process.env) {
  return env.VOICE_TEST_MODE==="true" && (env.VOICE_TEST_ACCESS_CODE?.length ?? 0)>=32;
}
export function voiceTestRequired(env:Settings=process.env) {
  return voiceTestConfigured(env) && env.VOICE_INVITE_SMOKE_VERIFIED!=="true";
}
export function voiceRuntimeEnabled(env:Settings=process.env,production=process.env.NODE_ENV==="production") {
  return env.VOICE_ENABLED==="true" && (!production || env.VOICE_INVITE_SMOKE_VERIFIED==="true" || voiceTestConfigured(env));
}
function signature(payload:string) {return createHmac("sha256",process.env.VOICE_TEST_ACCESS_CODE ?? "").update("voice-test:"+payload).digest("base64url");}
export function voiceTestCodeMatches(code:string) {
  if (!voiceTestConfigured()) return false;
  const hash=(value:string)=>createHash("sha256").update("voice-test-code:"+value).digest();
  return timingSafeEqual(hash(code),hash(process.env.VOICE_TEST_ACCESS_CODE!));
}
export function voiceTestAuthorized(request:NextRequest,now=Date.now()) {
  if (!voiceTestRequired()) return false;
  const value=request.cookies.get(VOICE_TEST_COOKIE)?.value ?? "";
  const parts=value.split(".");
  if (parts.length!==3 || !/^\d{13}$/.test(parts[0]) || !/^[a-f0-9]{32}$/.test(parts[1]) || !/^[A-Za-z0-9_-]{43}$/.test(parts[2])) return false;
  const expires=Number(parts[0]);
  if (expires<=now || expires>now+AGE*1000) return false;
  const expected=signature(parts.slice(0,2).join("."));
  return timingSafeEqual(Buffer.from(expected),Buffer.from(parts[2]));
}
export function attachVoiceTestCookie(response:NextResponse,now=Date.now()) {
  const payload=String(now+AGE*1000)+"."+randomBytes(16).toString("hex");
  response.cookies.set(VOICE_TEST_COOKIE,payload+"."+signature(payload),{
    httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/",maxAge:AGE,
  });
  return response;
}
