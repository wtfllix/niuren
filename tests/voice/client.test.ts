import { describe,it,expect,vi } from "vitest";
import { KookClient,KookApiError } from "../../lib/kook/client";
import { loadVoiceConfig } from "../../lib/voice/config";
const response = (code = 0,data: unknown = {}) => new Response(JSON.stringify({code,data}),{status: 200});
describe("KOOK HTTP client",() => {
  it("sends Bot auth, uses official host and checks nonzero code without leaking response",async () => {
    const http = vi.fn<typeof fetch>().mockResolvedValue(response(40000,{Authorization: "secret"}));
    const api = new KookClient("private-token",http);
    const logger = vi.spyOn(console,"log").mockImplementation(() => {});
    try {
      await expect(api.me()).rejects.toMatchObject({code: 40000,message: "KOOK API request failed"});
      const [url,options] = http.mock.calls[0];
      expect(String(url)).toBe("https://www.kookapp.cn/api/v3/user/me");
      expect(options?.headers).toMatchObject({Authorization: "Bot private-token"});
      expect(options?.signal).toBeInstanceOf(AbortSignal);
      expect(JSON.stringify(logger.mock.calls)).not.toContain("private-token");
      expect(JSON.stringify(logger.mock.calls)).not.toContain("Authorization");
    } finally { logger.mockRestore(); }
  });
  it("honors bounded 429 Retry-After",async () => {
    const http = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response("",{status: 429,headers: {"Retry-After": "2"}}))
      .mockResolvedValueOnce(response(0,{id: "1"}));
    const sleep = vi.fn().mockResolvedValue(undefined);
    expect((await new KookClient("token",http,sleep).me()).id).toBe("1");
    expect(sleep).toHaveBeenCalledWith(2000);
  });
  it("never infinitely retries rate limits, nor waits an excessive Retry-After",async () => {
    const http = vi.fn<typeof fetch>().mockImplementation(async () => new Response("",{status: 429}));
    await expect(new KookClient("t",http,async () => {}).me()).rejects.toMatchObject({status: 429});
    expect(http).toHaveBeenCalledTimes(3);
    const long = vi.fn<typeof fetch>().mockResolvedValue(new Response("",{status: 429,headers: {"Retry-After": "9999"}}));
    await expect(new KookClient("t",long).me()).rejects.toMatchObject({status: 429});
    expect(long).toHaveBeenCalledTimes(1);
  });
  it("retries safe GET failures but never repeats ambiguous channel/message POST",async () => {
    const http = vi.fn<typeof fetch>().mockRejectedValue(new Error("Authorization: token"));
    const api = new KookClient("token",http,async () => {});
    await expect(api.me()).rejects.toBeInstanceOf(KookApiError);
    expect(http).toHaveBeenCalledTimes(3);http.mockClear();
    await expect(api.channelCreate({guild_id: "1",name: "room"})).rejects.toMatchObject({ambiguous: true});
    expect(http).toHaveBeenCalledTimes(1);
  });
  it("creates then updates a user permission using the documented two-step API",async () => {
    const http = vi.fn<typeof fetch>().mockResolvedValueOnce(response(0,{permission_overwrites: [],permission_users: []}))
      .mockResolvedValueOnce(response()).mockResolvedValueOnce(response());
    await new KookClient("t",http).setPermission("1","user_id","2",7,0);
    expect(http.mock.calls.map(c => new URL(String(c[0])).pathname)).toEqual([
      "/api/v3/channel-role/index","/api/v3/channel-role/create","/api/v3/channel-role/update",
    ]);
    expect(JSON.parse(String(http.mock.calls[1][1]?.body))).toEqual({channel_id: "1",type: "user_id",value: "2"});
    expect(JSON.parse(String(http.mock.calls[2][1]?.body))).toMatchObject({allow: 7,deny: 0});
  });
  it("malformed upstream errors are normalized",async () => {
    const http = vi.fn<typeof fetch>().mockResolvedValue(new Response("secret invalid JSON"));
    await expect(new KookClient("t",http).me()).rejects.toMatchObject({message: "KOOK API request failed",code: -2});
  });
  it("missing-channel fallback lists voice channels explicitly, including later pages",async () => {
    const http = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("",{status: 403}))
      .mockResolvedValueOnce(response(0,{items: [],meta: {page_total: 2}}))
      .mockResolvedValueOnce(response(0,{items: [{id: "123"}],meta: {page_total: 2}}));
    expect(await new KookClient("t",http).channelExists("123","456")).toBe(true);
    for (const call of http.mock.calls.slice(1)) expect(new URL(String(call[0])).searchParams.get("type")).toBe("2");
  });
  it("malformed occupancy never becomes an empty-room result",async () => {
    for (const data of [null,{}, {users: []},[{}]]) {
      const http = vi.fn<typeof fetch>().mockResolvedValue(response(0,data));
      await expect(new KookClient("t",http).channelUsers("1")).rejects.toMatchObject({code: -2});
    }
  });
  it("config errors report only key names",() => {
    const token = "unprintable-secret";
    expect(() => loadVoiceConfig({KOOK_BOT_TOKEN: token})).toThrow("KOOK_GUILD_ID");
    try { loadVoiceConfig({KOOK_BOT_TOKEN: token}); } catch (e) { expect(String(e)).not.toContain(token); }
  });
});
