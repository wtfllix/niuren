import { setTimeout as delay } from "node:timers/promises";
import { log } from "./logger.ts";
import { z } from "zod";
import type { PermissionState } from "./permissions.ts";

export class KookApiError extends Error {
  constructor(public readonly code: number, public readonly status: number, public readonly ambiguous = false) {
    super("KOOK API request failed");
  }
}
export interface KookChannel { id: string; guild_id: string; parent_id: string; type: number; is_category: boolean | 0 | 1; }
export interface KookUser { id: string; nickname?: string; username?: string; bot?: boolean; }
type Params = Record<string, string | number | string[]>;
const userSchema = z.object({id: z.string().regex(/^\d+$/),nickname: z.string().optional(),username: z.string().optional(),bot: z.boolean().optional()});
const channelSchema = z.object({
  id: z.string().regex(/^\d+$/),guild_id: z.string().regex(/^\d+$/),
  parent_id: z.string().nullable().optional().transform(v => v ?? "0"),
  type: z.number().int(),is_category: z.union([z.boolean(),z.literal(0),z.literal(1)]),
});
const permissionsSchema = z.object({
  permission_overwrites: z.array(z.object({
    role_id: z.union([z.number().int().nonnegative(),z.string().regex(/^\d+$/)]),
    allow: z.number().int().nonnegative(),deny: z.number().int().nonnegative(),
  })),
  permission_users: z.array(z.object({
    user: z.object({id: z.string().regex(/^\d+$/)}).optional(),user_id: z.string().regex(/^\d+$/).optional(),
    allow: z.number().int().nonnegative(),deny: z.number().int().nonnegative(),
  })),
});
function validate<T>(path: string,schema: z.ZodType<T>,data: unknown,ambiguous = false): T {
  const parsed = schema.safeParse(data);
  if (!parsed.success) { log("kook_api_error",{path,code: -2,status: 200});throw new KookApiError(-2,200,ambiguous); }
  return parsed.data;
}
export class KookClient {
  constructor(private readonly token: string, private readonly http: typeof fetch = fetch,
    private readonly sleep: (ms: number) => Promise<unknown> = delay) {}
  async request<T>(path: string, method: "GET" | "POST", params: Params = {}): Promise<T> {
    for (let attempt = 0; attempt < 3; attempt++) {
      let response: Response;
      try {
        const url = new URL("https://www.kookapp.cn/api/v3" + path);
        if (method === "GET") for (const [k,v] of Object.entries(params)) url.searchParams.set(k, String(v));
        response = await this.http(url, { method,
          headers: { Authorization: "Bot " + this.token, "Content-Type": "application/json" },
          body: method === "POST" ? JSON.stringify(params) : undefined,
          signal: AbortSignal.timeout(10_000) });
      } catch {
        log("kook_api_error", { path, attempt });
        // A timed-out mutation may already have succeeded. Never replay it blindly.
        if (method === "GET" && attempt < 2) { await this.sleep(500 * 2 ** attempt); continue; }
        throw new KookApiError(-1, 0, method === "POST");
      }
      if (response.status === 429) {
        await response.body?.cancel();
        log("kook_api_error", { path, status: 429, attempt });
        const seconds = Number(response.headers.get("Retry-After") ?? "1");
        if (attempt < 2 && Number.isFinite(seconds) && seconds >= 0 && seconds <= 30) {
          await this.sleep(Math.max(500, seconds * 1000)); continue;
        }
        throw new KookApiError(429, 429);
      }
      if (!response.ok) {
        let code = -1;
        try {
          const errorEnvelope = await response.json();
          if (Number.isInteger(errorEnvelope?.code)) code = errorEnvelope.code;
        } catch { /* No raw error response is retained or logged. */ }
        log("kook_api_error", { path, code, status: response.status, attempt });
        if (method === "GET" && response.status >= 500 && attempt < 2) { await this.sleep(500 * 2 ** attempt); continue; }
        throw new KookApiError(code, response.status, method === "POST" && response.status >= 500);
      }
      let envelope: { code: number; data: T };
      try {
        envelope = await response.json();
        if (!Number.isInteger(envelope.code) || !("data" in envelope)) throw new Error();
      } catch { throw new KookApiError(-2, response.status, method === "POST"); }
      if (envelope.code !== 0) {
        log("kook_api_error", { path, code: envelope.code, status: response.status, attempt });
        throw new KookApiError(envelope.code, response.status);
      }
      return envelope.data;
    }
    throw new KookApiError(429, 429);
  }
  async me() { return validate("/user/me",userSchema,await this.request("/user/me", "GET")); }
  async user(user_id: string, guild_id: string) { return validate("/user/view",userSchema,await this.request("/user/view", "GET", { user_id, guild_id })); }
  gateway() { return this.request<{url: string}>("/gateway/index", "GET", { compress: 0 }); }
  messageCreate(params: Params) { return this.request<{msg_id: string}>("/message/create", "POST", params); }
  directMessage(params: Params) { return this.request<{msg_id: string}>("/direct-message/create", "POST", params); }
  messageView(msg_id: string) { return this.request<{id: string}>("/message/view", "GET", { msg_id }); }
  messageDelete(msg_id: string) { return this.request("/message/delete", "POST", { msg_id }); }
  messagePin(msg_id: string, target_id: string) { return this.request("/message/pin", "POST", { msg_id, target_id }); }
  channelCreate(params: Params) { return this.request<KookChannel>("/channel/create", "POST", params); }
  channelUpdate(params: Params) { return this.request("/channel/update", "POST", params); }
  channelDelete(channel_id: string) { return this.request("/channel/delete", "POST", { channel_id }); }
  async channelView(target_id: string) { return validate("/channel/view",channelSchema,await this.request("/channel/view", "GET", { target_id })); }
  async channelList(guild_id: string, page = 1) {
    return validate("/channel/list",z.object({items: z.array(z.object({id: z.string().regex(/^\d+$/)})),
      meta: z.object({page_total: z.number().int().nonnegative()})}),
      await this.request("/channel/list", "GET", { guild_id, page, page_size: 50, type: 2 }));
  }
  async channelUsers(channel_id: string) { return validate("/channel/user-list",z.array(userSchema),await this.request("/channel/user-list", "GET", { channel_id })); }
  async permissions(channel_id: string): Promise<PermissionState> { return validate("/channel-role/index",permissionsSchema,await this.request("/channel-role/index", "GET", { channel_id })); }
  roleCreate(params: Params) { return this.request("/channel-role/create", "POST", params); }
  roleUpdate(params: Params) { return this.request("/channel-role/update", "POST", params); }
  roleDelete(params: Params) { return this.request("/channel-role/delete", "POST", params); }
  kickout(channel_id: string, user_id: string) { return this.request("/channel/kickout", "POST", { channel_id, user_id }); }
  async inviteCreate(channel_id: string) {
    return validate("/invite/create",z.object({url: z.string().url()}),
      await this.request("/invite/create","POST",{channel_id,duration: 0,setting_times: -1}),true);
  }
  inviteDelete(url_code: string,guild_id: string) {return this.request("/invite/delete","POST",{url_code,guild_id});}
  async inviteList(guild_id: string,page = 1) {
    return validate("/invite/list",z.object({
      items: z.array(z.object({channel_id: z.string(),url_code: z.string(),url: z.string().url()})),
      meta: z.object({page_total: z.number().int().nonnegative()}),
    }),await this.request("/invite/list","GET",{guild_id,page,page_size: 50}));
  }
  async setPermission(channel_id: string, type: "role_id" | "user_id", value: string, allow: number, deny: number) {
    const state = await this.permissions(channel_id);
    const exists = type === "role_id"
      ? state.permission_overwrites.some(p => String(p.role_id) === value)
      : state.permission_users.some(p => (p.user?.id ?? p.user_id) === value);
    const params = { channel_id, type, value };
    if (!exists) await this.roleCreate(params);
    await this.roleUpdate({ ...params, allow, deny });
  }
  // The API uses general errors for missing channels. A successful full guild
  // listing distinguishes a missing channel from permission/network failures.
  async channelExists(channelId: string, guildId: string) {
    try { return (await this.channelView(channelId)).guild_id === guildId; }
    catch {
      for (let page = 1; page <= 100; page++) {
        const list = await this.channelList(guildId, page);
        if (list.items.some(c => c.id === channelId)) return true;
        if (page >= list.meta.page_total) return false;
      }
      throw new Error("Channel listing incomplete");
    }
  }
}
