import { vi } from "vitest";
import { KookClient, type KookChannel, type KookUser } from "../../lib/kook/client";
import { loadKookConfig } from "../../lib/kook/config";
import { PRIVATE_DENY, type PermissionState } from "../../lib/kook/permissions";

export const config = loadKookConfig({
  KOOK_BOT_TOKEN: "test-token-never-log",KOOK_GUILD_ID: "100",
  KOOK_SERVICE_CHANNEL_ID: "200",KOOK_PRIVATE_CATEGORY_ID: "300",KOOK_ADMIN_USER_IDS: "900",
});
export function fakeApi() {
  const api = new KookClient(config.KOOK_BOT_TOKEN);
  const channels = new Map<string,KookChannel>([
    ["300",{id: "300",guild_id: "100",parent_id: "0",type: 1,is_category: true}],
    ["200",{id: "200",guild_id: "100",parent_id: "0",type: 1,is_category: false}],
  ]);
  const permissions = new Map<string,PermissionState>([
    ["300",{permission_overwrites: [{role_id: 0,allow: 0,deny: PRIVATE_DENY}],permission_users: []}],
  ]);
  const occupants = new Map<string,KookUser[]>();
  let sequence = 400;
  vi.spyOn(api,"channelView").mockImplementation(async id => {
    const channel = channels.get(id);
    if (!channel) throw new Error("not found");
    return structuredClone(channel);
  });
  vi.spyOn(api,"channelList").mockImplementation(async () => ({items: [...channels.values()],meta: {page_total: 1}}));
  vi.spyOn(api,"channelCreate").mockImplementation(async params => {
    const channel = { id: String(sequence++),guild_id: String(params.guild_id),parent_id: String(params.parent_id),type: Number(params.type),is_category: false };
    channels.set(channel.id,channel);
    permissions.set(channel.id,structuredClone(permissions.get("300")!));
    return channel;
  });
  vi.spyOn(api,"channelDelete").mockImplementation(async id => { channels.delete(id);permissions.delete(id);return {}; });
  vi.spyOn(api,"channelUpdate").mockResolvedValue({});
  vi.spyOn(api,"permissions").mockImplementation(async id => structuredClone(permissions.get(id)!));
  vi.spyOn(api,"roleCreate").mockImplementation(async params => {
    const state = permissions.get(String(params.channel_id))!;
    if (params.type === "role_id") state.permission_overwrites.push({role_id: String(params.value),allow: 0,deny: 0});
    else state.permission_users.push({user: {id: String(params.value)},allow: 0,deny: 0});
    return {};
  });
  vi.spyOn(api,"roleUpdate").mockImplementation(async params => {
    const state = permissions.get(String(params.channel_id))!;
    const entry = params.type === "role_id" ? state.permission_overwrites.find(p => String(p.role_id) === params.value)
      : state.permission_users.find(p => p.user?.id === params.value);
    if (!entry) throw new Error("override missing");
    entry.allow = Number(params.allow);entry.deny = Number(params.deny);
    return {};
  });
  vi.spyOn(api,"roleDelete").mockImplementation(async params => {
    const state = permissions.get(String(params.channel_id))!;
    if (params.type === "role_id") state.permission_overwrites = state.permission_overwrites.filter(p => String(p.role_id) !== params.value);
    else state.permission_users = state.permission_users.filter(p => p.user?.id !== params.value);
    return {};
  });
  vi.spyOn(api,"channelUsers").mockImplementation(async id => structuredClone(occupants.get(id) ?? []));
  vi.spyOn(api,"user").mockImplementation(async id => ({id,nickname: "小明"}));
  vi.spyOn(api,"kickout").mockImplementation(async (id,user) => { occupants.set(id,(occupants.get(id) ?? []).filter(u => u.id !== user));return {}; });
  let msg = 0;
  vi.spyOn(api,"messageCreate").mockImplementation(async () => ({msg_id: "message-"+ ++msg}));
  vi.spyOn(api,"directMessage").mockImplementation(async () => ({msg_id: "direct-"+ ++msg}));
  vi.spyOn(api,"messagePin").mockResolvedValue({});
  vi.spyOn(api,"messageView").mockImplementation(async id => ({id}));
  vi.spyOn(api,"messageDelete").mockResolvedValue({});
  return {api,channels,permissions,occupants};
}
