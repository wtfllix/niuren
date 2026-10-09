export const KOOK_PERMISSION = {
  CREATE_INVITE: 8,
  MANAGE_CHANNEL: 32,
  VIEW_CHANNEL: 2048,
  VOICE_CONNECT: 32768,
  VOICE_FREE_MIC: 4194304,
  VOICE_PASSIVE_CONNECT: 1048576,
  VOICE_SPEAK: 8388608,
} as const;
export const PRIVATE_DENY = KOOK_PERMISSION.VIEW_CHANNEL | KOOK_PERMISSION.VOICE_CONNECT;
export const MEMBER_ALLOW = PRIVATE_DENY | KOOK_PERMISSION.VOICE_FREE_MIC;

export interface PermissionState {
  permission_overwrites: { role_id: number | string; allow: number; deny: number }[];
  permission_users: { user?: { id: string }; user_id?: string; allow: number; deny: number }[];
}
export function assertPrivatePermissions(state: PermissionState, permittedUsers: string[]) {
  const everyone = state.permission_overwrites.find(p => String(p.role_id) === "0");
  if (!everyone || (everyone.deny & PRIVATE_DENY) !== PRIVATE_DENY
    || state.permission_overwrites.some(p => (p.allow & PRIVATE_DENY) !== 0)
    || state.permission_users.some(p => (p.allow & PRIVATE_DENY) !== 0
      && !permittedUsers.includes(p.user?.id ?? p.user_id ?? ""))) {
    throw new Error("Private channel permission check failed");
  }
}
