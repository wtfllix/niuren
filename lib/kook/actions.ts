export const ACTION = {
  CREATE: "voice_room:create", HELP: "voice_room:help", DASHBOARD: "voice_room:dashboard",
  INVITE: "voice_room:invite", REMOVE: "voice_room:remove_member", SETTINGS: "voice_room:settings",
  RENAME: "voice_room:rename", CAPACITY: "voice_room:capacity", CLOSE: "voice_room:close",
  CONFIRM: "voice_room:close_confirm", CANCEL: "voice_room:close_cancel",
} as const;
export const capacityAction = (n: number) => ACTION.CAPACITY + ":" + n;
export function parseAction(value: string, maxLimit: number) {
  if (Object.values(ACTION).includes(value as typeof ACTION[keyof typeof ACTION])) return { value };
  const match = /^voice_room:capacity:([1-9]\d?)$/.exec(value);
  if (!match) return null;
  const capacity = Number(match[1]);
  return capacity >= 2 && capacity <= maxLimit ? { value: ACTION.CAPACITY, capacity } : null;
}
