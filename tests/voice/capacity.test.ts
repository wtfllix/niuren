import { describe,expect,it } from "vitest";
import { loadVoiceConfig } from "../../lib/voice/config";
const env={KOOK_BOT_TOKEN:"test",KOOK_GUILD_ID:"100",KOOK_VOICE_CATEGORY_ID:"300"};
describe("voice default capacity configuration",()=>{
  it("keeps the default at eight",()=>expect(loadVoiceConfig(env).KOOK_VOICE_DEFAULT_LIMIT).toBe(8));
  it.each(["2","12"])("accepts boundary %s",limit=>{
    expect(loadVoiceConfig({...env,KOOK_VOICE_DEFAULT_LIMIT:limit}).KOOK_VOICE_DEFAULT_LIMIT).toBe(Number(limit));
  });
  it.each(["0","1","13","99","1.5"])("rejects out-of-policy default %s",limit=>{
    expect(()=>loadVoiceConfig({...env,KOOK_VOICE_DEFAULT_LIMIT:limit})).toThrow("KOOK_VOICE_DEFAULT_LIMIT");
  });
});
