import { z } from "zod";
import { VOICE_MIN_CAPACITY,VOICE_MAX_CAPACITY } from "./capacity.ts";
const positive = (fallback: number,max: number) => z.preprocess(v=>v===undefined||v===""?fallback:v,z.coerce.number().int().min(1).max(max));
const schema = z.object({
  KOOK_BOT_TOKEN: z.string().trim().min(1),
  KOOK_GUILD_ID: z.string().regex(/^\d+$/),
  KOOK_VOICE_CATEGORY_ID: z.string().regex(/^\d+$/),
  KOOK_VOICE_DEFAULT_LIMIT: positive(8,VOICE_MAX_CAPACITY).refine(n=>n>=VOICE_MIN_CAPACITY),
  KOOK_VOICE_MAX_ACTIVE_SESSIONS: positive(30,900),
  VOICE_UNUSED_TTL_MINUTES: positive(15,1440),
  VOICE_EMPTY_TTL_MINUTES: positive(10,1440),
  VOICE_ENABLED: z.enum(["true","false"]).default("false"),
  VOICE_TEST_MODE: z.enum(["true","false"]).default("false"),
  VOICE_TEST_ACCESS_CODE: z.string().default(""),
  // Explicit release gate: set true only after PC/mobile hidden-channel Invite smoke passes.
  VOICE_INVITE_SMOKE_VERIFIED: z.enum(["true","false"]).default("false"),
});
export function loadVoiceConfig(env: Record<string,string | undefined> = process.env) {
  const result = schema.safeParse(env);
  if (!result.success) throw new Error("Voice configuration invalid: "+[...new Set(result.error.issues.map(i=>i.path.join(".")))].join(", "));
  return result.data;
}
export type VoiceConfig = ReturnType<typeof loadVoiceConfig>;
