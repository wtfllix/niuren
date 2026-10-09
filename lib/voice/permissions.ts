import { KOOK_PERMISSION,PRIVATE_DENY,assertPrivatePermissions,type PermissionState } from "../kook/permissions.ts";
const LEGACY_INVITE_ALLOW = KOOK_PERMISSION.VOICE_PASSIVE_CONNECT | KOOK_PERMISSION.VOICE_FREE_MIC | KOOK_PERMISSION.VOICE_SPEAK;
const LEGACY_BOT_ALLOW = PRIVATE_DENY | LEGACY_INVITE_ALLOW;
export const OPEN_VOICE_ALLOW = LEGACY_BOT_ALLOW | KOOK_PERMISSION.CREATE_INVITE;
export const OPEN_VOICE_DENY = 0;
export const BOT_ALLOW = OPEN_VOICE_ALLOW;
export function assertOpenVoicePermissions(state:PermissionState,botId:string) {
  const everyone=state.permission_overwrites.find(p=>String(p.role_id)==="0");
  if (!everyone || (everyone.allow & OPEN_VOICE_ALLOW)!==OPEN_VOICE_ALLOW || (everyone.deny & OPEN_VOICE_ALLOW)!==0
    || state.permission_overwrites.some(p=>(p.allow & ~OPEN_VOICE_ALLOW)!==0)
    || state.permission_users.some(p=>(p.allow & ~OPEN_VOICE_ALLOW)!==0))
    throw new Error("Open voice channel permissions invalid");
  const bot=state.permission_users.find(p=>(p.user?.id ?? p.user_id)===botId);
  if (!bot || (bot.allow & BOT_ALLOW)!==BOT_ALLOW || (bot.deny & BOT_ALLOW)!==0)
    throw new Error("Bot channel permissions invalid");
}
// Recognize only the two deployed policies; never widen arbitrary overrides.
export function previousVoicePermissions(state:PermissionState,botId:string) {
  const everyone=state.permission_overwrites.find(p=>String(p.role_id)==="0");
  const bot=state.permission_users.find(p=>(p.user?.id ?? p.user_id)===botId);
  if (!everyone || !bot || (bot.allow & LEGACY_BOT_ALLOW)!==LEGACY_BOT_ALLOW || (bot.deny & LEGACY_BOT_ALLOW)!==0
    || state.permission_overwrites.some(p=>(p.allow & ~OPEN_VOICE_ALLOW)!==0)
    || state.permission_users.some(p=>(p.allow & ~OPEN_VOICE_ALLOW)!==0)) return false;
  if (everyone.allow===LEGACY_INVITE_ALLOW && everyone.deny===PRIVATE_DENY) {
    try {assertPrivatePermissions(state,[botId]);return true;} catch {return false;}
  }
  const blocked=KOOK_PERMISSION.VOICE_CONNECT | KOOK_PERMISSION.CREATE_INVITE;
  return everyone.allow===(KOOK_PERMISSION.VIEW_CHANNEL | LEGACY_INVITE_ALLOW) && everyone.deny===blocked
    && !state.permission_overwrites.some(p=>(p.allow & blocked)!==0)
    && !state.permission_users.some(p=>(p.user?.id ?? p.user_id)!==botId && (p.allow & blocked)!==0);
}
export function inviteCode(url: string) {
  const parsed = new URL(url);
  if (parsed.protocol!=="https:" || parsed.username || parsed.password
    || !["kook.top","kook.vip","kookapp.cn","www.kookapp.cn"].includes(parsed.hostname))
    throw new Error("Invalid KOOK invite URL");
  const code = parsed.pathname.split("/").filter(Boolean).at(-1);
  if (!code || !/^[A-Za-z0-9_-]{2,80}$/.test(code)) throw new Error("Invalid KOOK invite code");
  return code;
}
