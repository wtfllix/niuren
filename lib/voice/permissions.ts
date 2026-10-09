import { KOOK_PERMISSION,PRIVATE_DENY,assertPrivatePermissions,type PermissionState } from "../kook/permissions.ts";
const LEGACY_INVITE_ALLOW = KOOK_PERMISSION.VOICE_PASSIVE_CONNECT | KOOK_PERMISSION.VOICE_FREE_MIC | KOOK_PERMISSION.VOICE_SPEAK;
const LEGACY_BOT_ALLOW = PRIVATE_DENY | LEGACY_INVITE_ALLOW;
export const INVITE_ALLOW = KOOK_PERMISSION.VIEW_CHANNEL | LEGACY_INVITE_ALLOW;
export const INVITE_DENY = KOOK_PERMISSION.VOICE_CONNECT | KOOK_PERMISSION.CREATE_INVITE;
export const BOT_ALLOW = INVITE_ALLOW | INVITE_DENY;
export function assertInviteOnlyPermissions(state: PermissionState,botId: string) {
  const everyone = state.permission_overwrites.find(p=>String(p.role_id)==="0");
  if (!everyone || (everyone.allow & INVITE_ALLOW)!==INVITE_ALLOW || (everyone.deny & INVITE_ALLOW)!==0
    || (everyone.deny & INVITE_DENY)!==INVITE_DENY
    || state.permission_overwrites.some(p=>(p.allow & INVITE_DENY)!==0)
    || state.permission_users.some(p=>(p.user?.id ?? p.user_id)!==botId && (p.allow & INVITE_DENY)!==0))
    throw new Error("Invite-only channel permissions invalid");
  const bot = state.permission_users.find(p=>(p.user?.id ?? p.user_id)===botId);
  if (!bot || (bot.allow & BOT_ALLOW)!==BOT_ALLOW || (bot.deny & BOT_ALLOW)!==0)
    throw new Error("Bot channel permissions invalid");
}
// Only a known previous policy may be upgraded automatically on tracked rooms.
export function legacyHiddenInvitePermissions(state:PermissionState,botId:string) {
  try {assertPrivatePermissions(state,[botId]);} catch {return false;}
  if (state.permission_overwrites.some(p=>(p.allow & INVITE_DENY)!==0)
    || state.permission_users.some(p=>(p.user?.id ?? p.user_id)!==botId && (p.allow & INVITE_DENY)!==0)) return false;
  const everyone=state.permission_overwrites.find(p=>String(p.role_id)==="0");
  const bot=state.permission_users.find(p=>(p.user?.id ?? p.user_id)===botId);
  return !!everyone && everyone.allow===LEGACY_INVITE_ALLOW && everyone.deny===PRIVATE_DENY
    && !!bot && (bot.allow & LEGACY_BOT_ALLOW)===LEGACY_BOT_ALLOW && (bot.deny & LEGACY_BOT_ALLOW)===0;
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
