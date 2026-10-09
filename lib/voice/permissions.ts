import { KOOK_PERMISSION,PRIVATE_DENY,MEMBER_ALLOW,assertPrivatePermissions,type PermissionState } from "../kook/permissions.ts";
export const INVITE_ALLOW = KOOK_PERMISSION.VOICE_PASSIVE_CONNECT | KOOK_PERMISSION.VOICE_FREE_MIC | KOOK_PERMISSION.VOICE_SPEAK;
export const BOT_ALLOW = MEMBER_ALLOW | INVITE_ALLOW;
export function assertHiddenInvitePermissions(state: PermissionState,botId: string) {
  assertPrivatePermissions(state,[botId]);
  const everyone = state.permission_overwrites.find(p=>String(p.role_id)==="0");
  if (!everyone || (everyone.allow & INVITE_ALLOW)!==INVITE_ALLOW || (everyone.deny & INVITE_ALLOW)!==0)
    throw new Error("Passive invite permissions invalid");
  const bot = state.permission_users.find(p=>(p.user?.id ?? p.user_id)===botId);
  if (!bot || (bot.allow & BOT_ALLOW)!==BOT_ALLOW || (bot.deny & PRIVATE_DENY)!==0)
    throw new Error("Bot channel permissions invalid");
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
