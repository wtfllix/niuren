import { z } from "zod";

const id = z.string().trim().regex(/^\d+$/);
const integer = (fallback: number, min: number, max: number) =>
  z.preprocess(v => v === undefined || v === "" ? fallback : v, z.coerce.number().int().min(min).max(max));
const schema = z.object({
  KOOK_BOT_TOKEN: z.string().trim().min(1),
  KOOK_GUILD_ID: id,
  KOOK_SERVICE_CHANNEL_ID: id,
  KOOK_PRIVATE_CATEGORY_ID: id,
  KOOK_ADMIN_USER_IDS: z.string().transform(v => v.split(",").map(s => s.trim()).filter(Boolean)).pipe(z.array(id).min(1)),
  KOOK_VOICE_DEFAULT_LIMIT: integer(8, 2, 99),
  KOOK_VOICE_MAX_LIMIT: integer(12, 2, 99),
  KOOK_VOICE_EMPTY_TTL_MINUTES: integer(10, 1, 1440),
  KOOK_VOICE_CREATE_COOLDOWN_SECONDS: integer(60, 1, 86400),
  KOOK_VOICE_MAX_ACTIVE_ROOMS: integer(30, 1, 500),
  // Use temporary cards only after the real-client click smoke test passes.
  KOOK_CARD_DELIVERY: z.enum(["temporary", "direct", "channel"]).default("direct"),
});

export function loadKookConfig(env: Record<string,string | undefined> = process.env) {
  const result = schema.safeParse(env);
  if (!result.success) {
    // Never expose validation input, including the token.
    throw new Error("KOOK configuration invalid: " + [...new Set(result.error.issues.map(i => i.path.join(".")))].join(", "));
  }
  if (result.data.KOOK_VOICE_DEFAULT_LIMIT > result.data.KOOK_VOICE_MAX_LIMIT) {
    throw new Error("KOOK_VOICE_DEFAULT_LIMIT exceeds KOOK_VOICE_MAX_LIMIT");
  }
  return result.data;
}
export type KookConfig = ReturnType<typeof loadKookConfig>;
