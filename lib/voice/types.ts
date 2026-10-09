export type VoiceCodeType = "TEMPORARY" | "FIXED" | "RESERVED";
export interface VoiceCode {
  code: string;type: VoiceCodeType;status: "AVAILABLE" | "ALLOCATED" | "RESERVED";
  owner_user_id: string | null;anonymous_owner_hash: string | null;manage_token_hash: string | null;
  created_at: Date;updated_at: Date;last_used_at: Date | null;
}
export interface VoiceSession {
  id: string;code: string;guild_id: string;kook_channel_id: string | null;
  kook_invite_url: string | null;kook_invite_code: string | null;
  status: "CREATING" | "ACTIVE" | "CLOSING" | "CLOSED";
  name: string;limit_amount: number;member_count: number;
  empty_since: Date | null;first_joined_at: Date | null;
  creation_uncertain: boolean;invite_validated_at: Date | null;
  created_at: Date;updated_at: Date;closed_at: Date | null;
}
export interface VoiceActor { anonymousHash: string;manageTokenHash: string | null;userId: string | null; }
export class VoiceError extends Error {
  constructor(message: string,public readonly status = 400,public readonly retryAfter?: number) {super(message);}
}
export const NOT_FOUND = "未找到有效牛棚，请检查房间号。";
// The database, URLs and business keys are strings. Expansion changes this one rule/pool seed.
export function validCode(code: string) { return /^[1-9]\d{2}$/.test(code); }
export function validateCode(code: string) {
  if (!validCode(code)) throw new VoiceError("请输入 100–999 的牛棚号。");
  return code;
}
export interface PublicVoiceRoom {
  code: string;name: string;limit: number;members: number;active: boolean;
}
