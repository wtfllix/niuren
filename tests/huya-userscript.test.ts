import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const script = readFileSync("scripts/userscripts/niu123-huya-checkin.user.js", "utf8");
const TOKEN_KEY = "niu_live_checkin_token";
const DATE_KEY = "niu_live_checkin_last_success_date";
const token = "niu_live_test_token";
const today = "2026-09-14";

type FakeElement = {
  id: string; textContent: string; style: { cssText: string; display: string }; hidden: boolean; type: string;
  children: FakeElement[]; attributes: Record<string, string>; onclick: (() => void) | null;
  appendChild: (child: FakeElement) => FakeElement;
  replaceChildren: (...children: FakeElement[]) => void;
  setAttribute: (name: string, value: string) => void;
  click: () => void;
  remove: () => void;
};

class FixedDate extends Date {
  constructor(...args: ConstructorParameters<typeof Date>) {
    if (args.length) super(...args);
    else super("2026-09-13T16:05:00.000Z");
  }
}

function boot(initial: Record<string, string> = {}, url = "https://www.huya.com/116864") {
  const values = new Map(Object.entries(initial));
  const requests: Array<{ headers: Record<string, string>; onload: (response: { status: number; responseText: string }) => void; onerror: () => void; ontimeout: () => void; timeout: number; method: string; url: string; data?: string }> = [];
  const danmuRequests: typeof requests = [];
  const menus = new Map<string, () => void>();
  const nodes = new Map<string, FakeElement>();
  const prompts: Array<string | null> = [];
  const ticks = new Map<number, () => void>();
  const location = new URL(url);
  function createElement(): FakeElement {
    return {
      id: "", textContent: "", style: { cssText: "", display: "" }, hidden: false, type: "", children: [], attributes: {}, onclick: null,
      appendChild(child) { this.children.push(child); if (child.id) nodes.set(child.id, child); return child; },
      replaceChildren(...children) { this.children = children; },
      setAttribute(name, value) { this.attributes[name] = value; },
      click() { this.onclick?.(); },
      remove() { nodes.delete(this.id); },
    };
  }
  const body = createElement();
  const document = {
    getElementById: (id: string) => nodes.get(id) ?? null,
    createElement,
    body,
  };
  runInNewContext(script, {
    location, document, Date: FixedDate, Intl, console,
    GM_getValue: (key: string, fallback: string) => values.get(key) ?? fallback,
    GM_setValue: (key: string, value: string) => { values.set(key, value); },
    GM_deleteValue: (key: string) => { values.delete(key); },
    GM_registerMenuCommand: (name: string, handler: () => void) => { menus.set(name, handler); },
    GM_xmlhttpRequest: (options: typeof requests[number]) => {
      if (options.url.includes("/api/v1/danmu/")) danmuRequests.push(options);
      else requests.push(options);
    },
    prompt: () => prompts.shift() ?? null,
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: (handler: () => void, delay: number) => { ticks.set(delay, handler); },
  });
  function nodeText(node: FakeElement): string {
    return `${node.textContent}${node.children.map(nodeText).join("")}`;
  }
  return {
    values, requests, danmuRequests, menus, prompts, location,
    toast: () => nodes.get("niu-live-checkin-toast")?.textContent ?? "",
    panel: () => nodes.get("niu-live-danmu-panel"),
    panelText: () => { const panel = nodes.get("niu-live-danmu-panel"); return panel ? nodeText(panel) : ""; },
    tick: () => ticks.get(1500)?.(),
    refresh: () => ticks.get(15000)?.(),
    reply: async (status: number, newlyCheckedIn = true, requestIndex = requests.length - 1) => {
      requests[requestIndex].onload({ status, responseText: JSON.stringify({
        ok: true, newlyCheckedIn,
        checkin: { checkedInToday: true, totalDays: 128, lastCheckinDate: today },
        newHonors: [],
      }) });
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

describe("Huya live check-in userscript", () => {
  it("keeps metadata narrowly scoped and asks for only required permissions", () => {
    expect(script).toContain("// @match        https://www.huya.com/116864*");
    expect(script).toContain("// @match        https://huya.com/116864*");
    expect(script).not.toContain("// @match        https://www.huya.com/*");
    for (const grant of ["GM_xmlhttpRequest", "GM_getValue", "GM_setValue", "GM_deleteValue", "GM_registerMenuCommand"]) {
      expect(script).toContain(`// @grant        ${grant}`);
    }
    expect(script).toContain("// @connect      niu123.net");
  });

  it("does not request while unbound and shows guidance only once per page", () => {
    const app = boot();
    expect(app.requests).toHaveLength(0);
    expect(app.toast()).toContain("尚未绑定");
    app.location.hash = "#chat";
    app.tick();
    expect(app.requests).toHaveLength(0);
    expect(app.toast()).toContain("绑定 / 更换三千牛棚联动码");
  });

  it("uses Beijing date and records success only after a 200 response", async () => {
    const app = boot({ [TOKEN_KEY]: token });
    expect(app.requests).toHaveLength(1);
    expect(app.requests[0].method).toBe("POST");
    expect(app.requests[0].url).toBe("https://niu123.net/api/account/check-in/live");
    expect(app.requests[0].headers.Authorization).toBe(`Bearer ${token}`);
    expect(app.requests[0].data).toBe("{}");
    expect(app.requests[0].timeout).toBe(12000);
    expect(app.values.has(DATE_KEY)).toBe(false);
    await app.reply(200);
    expect(app.values.get(DATE_KEY)).toBe(today);
    expect(app.toast()).toContain("今日直播间打卡成功");
    expect(app.toast()).toContain("累计签到 128 天");
    expect(app.toast()).not.toContain(token);
  });

  it("treats an existing manual check-in as success and skips later automatic requests", async () => {
    const app = boot({ [TOKEN_KEY]: token });
    await app.reply(200, false);
    expect(app.toast()).toContain("今天已经打过卡啦");
    app.location.hash = "#later";
    app.tick();
    expect(app.requests).toHaveLength(1);
    expect(boot({ [TOKEN_KEY]: token, [DATE_KEY]: today }).requests).toHaveLength(0);
  });

  it("clears an invalid token without recording success", async () => {
    const app = boot({ [TOKEN_KEY]: token });
    await app.reply(401);
    expect(app.values.has(TOKEN_KEY)).toBe(false);
    expect(app.values.has(DATE_KEY)).toBe(false);
    expect(app.toast()).toContain("已失效");
  });

  it("keeps the token and retries after service and network failures", async () => {
    for (const failure of ["503", "network", "timeout"]) {
      const app = boot({ [TOKEN_KEY]: token });
      if (failure === "503") await app.reply(503);
      else {
        if (failure === "network") app.requests[0].onerror();
        else app.requests[0].ontimeout();
        await new Promise((resolve) => setImmediate(resolve));
      }
      expect(app.values.get(TOKEN_KEY)).toBe(token);
      expect(app.values.has(DATE_KEY)).toBe(false);
      expect(app.toast()).toContain("稍后重新进入直播间即可重试");
      app.location.hash = `#retry-${failure}`;
      app.tick();
      expect(app.requests).toHaveLength(2);
    }
  });

  it("replaces a token through the menu and uses the replacement", async () => {
    const app = boot({ [TOKEN_KEY]: token, [DATE_KEY]: today });
    app.prompts.push("  niu_live_replacement  ");
    app.menus.get("🐮 绑定 / 更换三千牛棚联动码")!();
    expect(app.values.get(TOKEN_KEY)).toBe("niu_live_replacement");
    expect(app.values.has(DATE_KEY)).toBe(false);
    expect(app.requests[0].headers.Authorization).toBe("Bearer niu_live_replacement");
    await app.reply(200);
    expect(app.values.get(DATE_KEY)).toBe(today);
  });

  it("forces a connection test past today's cache and deletes only local binding", async () => {
    const app = boot({ [TOKEN_KEY]: token, [DATE_KEY]: today });
    expect(app.requests).toHaveLength(0);
    app.menus.get("🔗 测试三千牛棚连接")!();
    expect(app.requests).toHaveLength(1);
    await app.reply(200, false);
    expect(app.toast()).toContain("连接正常");
    app.menus.get("🗑 删除本地联动码")!();
    expect(app.values.has(TOKEN_KEY)).toBe(false);
    expect(app.toast()).toContain("如需彻底撤销");
  });

  it("queues a connection test clicked during the automatic request", async () => {
    const app = boot({ [TOKEN_KEY]: token });
    app.menus.get("🔗 测试三千牛棚连接")!();
    expect(app.requests).toHaveLength(1);
    await app.reply(200);
    expect(app.requests).toHaveLength(2);
    await app.reply(200, false);
    expect(app.toast()).toContain("连接正常");
  });

  it("rejects a malformed success response without caching its date", async () => {
    const app = boot({ [TOKEN_KEY]: token });
    app.requests[0].onload({ status: 200, responseText: '{"ok":true}' });
    await new Promise((resolve) => setImmediate(resolve));
    expect(app.values.has(DATE_KEY)).toBe(false);
    expect(app.toast()).toContain("稍后重新进入直播间即可重试");
  });

  it("rejects a pasted code without the required prefix", () => {
    const app = boot();
    app.prompts.push("wrong-code");
    app.menus.get("🐮 绑定 / 更换三千牛棚联动码")!();
    expect(app.values.has(TOKEN_KEY)).toBe(false);
    expect(app.toast()).toContain("联动码格式不正确");
  });

  it("does not act on a path that merely starts with the target room number", () => {
    const app = boot({ [TOKEN_KEY]: token }, "https://www.huya.com/116864-other");
    expect(app.requests).toHaveLength(0);
    expect(app.panel()).toBeUndefined();
  });

  it("starts with a collapsed panel and expands to show server listener status and recent messages", async () => {
    const app = boot({ [TOKEN_KEY]: token, [DATE_KEY]: today });
    const panel = app.panel()!;
    const toggle = panel.children[0];
    const details = panel.children[1];
    expect(details.hidden).toBe(true);
    expect(toggle.attributes["aria-expanded"]).toBe("false");
    expect(app.danmuRequests).toHaveLength(1);
    expect(app.danmuRequests[0].url).toBe("https://niu123.net/api/v1/danmu/live");
    expect(app.danmuRequests[0].headers.Authorization).toBeUndefined();
    app.danmuRequests[0].onload({ status: 200, responseText: JSON.stringify({ room: {
      collectorStatus: "listening", lastCheckedAt: "2026-09-14T12:00:00Z", lastMessageAt: "2026-09-14T12:00:05Z",
    } }) });
    await new Promise((resolve) => setImmediate(resolve));
    expect(app.panelText()).toContain("监听中");
    toggle.onclick?.();
    expect(details.hidden).toBe(false);
    expect(toggle.attributes["aria-expanded"]).toBe("true");
    expect(app.danmuRequests).toHaveLength(3);
    expect(app.danmuRequests[1].url).toBe("https://niu123.net/api/v1/danmu/messages");
    app.danmuRequests[1].onload({ status: 200, responseText: JSON.stringify({ items: [{
      occurredAt: "2026-09-14T12:00:05Z", content: "测试弹幕 <script>不可执行</script>",
    }] }) });
    await new Promise((resolve) => setImmediate(resolve));
    expect(app.panelText()).toContain("测试弹幕 <script>不可执行</script>");
    expect(app.danmuRequests).toHaveLength(3);
    expect(app.danmuRequests[2].url).toBe("https://niu123.net/api/v1/danmu/realtime-top-messages");
    expect(app.danmuRequests[2].headers.Authorization).toBeUndefined();
    app.danmuRequests[2].onload({ status: 200, responseText: JSON.stringify({
      asOf: "2026-09-14T12:01:00Z",
      windows: [
        { window: "1m", items: [{ rank: 1, content: "一分钟热词", messageCount: 12 }] },
        { window: "5m", items: [{ rank: 1, content: "五分钟热词", messageCount: 34 }] },
        { window: "10m", items: [{ rank: 1, content: "十分钟热词", messageCount: 56 }] },
      ],
    }) });
    await new Promise((resolve) => setImmediate(resolve));
    expect(app.panelText()).toContain("最近 1 分钟");
    expect(app.panelText()).toContain("一分钟热词 · 12 次");
    expect(app.panelText()).toContain("最近 5 分钟");
    expect(app.panelText()).toContain("五分钟热词 · 34 次");
    expect(app.panelText()).toContain("最近 10 分钟");
    expect(app.panelText()).toContain("十分钟热词 · 56 次");
    toggle.onclick?.();
    expect(details.hidden).toBe(true);
    app.refresh();
    expect(app.danmuRequests).toHaveLength(4);
    expect(app.danmuRequests[3].url).toBe("https://niu123.net/api/v1/danmu/live");
  });

  it("adds a separate listener connection test to the userscript menu", async () => {
    const app = boot();
    app.menus.get("📡 测试弹幕监听连接")!();
    const panel = app.panel()!;
    expect(panel.children[1].hidden).toBe(false);
    expect(panel.children[0].attributes["aria-expanded"]).toBe("true");
    expect(app.danmuRequests).toHaveLength(3);
    app.danmuRequests[0].onload({ status: 503, responseText: JSON.stringify({ error: {
      code: "UPSTREAM_UNAVAILABLE", message: "弹幕数据源暂时不可用",
    } }) });
    await new Promise((resolve) => setImmediate(resolve));
    expect(app.panelText()).toContain("监听器暂时不可用");
    const refresh = panel.children[1].children[2];
    refresh.onclick?.();
    expect(refresh.textContent).toBe("连接中…");
    expect(app.danmuRequests).toHaveLength(4);
  });

  it("shows a safe error when the realtime top response is unavailable", async () => {
    const app = boot();
    app.menus.get("📡 测试弹幕监听连接")!();
    expect(app.danmuRequests).toHaveLength(3);
    app.danmuRequests[2].onload({ status: 429, responseText: "{}" });
    await new Promise((resolve) => setImmediate(resolve));
    expect(app.panelText()).toContain("请求过于频繁");
  });

  it("shows an unavailable state and recovers on the next refresh", async () => {
    const app = boot();
    app.danmuRequests[0].onload({ status: 503, responseText: "{}" });
    await new Promise((resolve) => setImmediate(resolve));
    expect(app.panelText()).toContain("服务不可用");
    app.refresh();
    expect(app.danmuRequests).toHaveLength(2);
    app.danmuRequests[1].onload({ status: 200, responseText: JSON.stringify({ room: {
      collectorStatus: "idle", lastCheckedAt: null, lastMessageAt: null,
    } }) });
    await new Promise((resolve) => setImmediate(resolve));
    expect(app.panelText()).toContain("待机");
  });

  it("hides the panel and stops polling after navigation away, then resumes on return", async () => {
    const app = boot();
    app.danmuRequests[0].onload({ status: 503, responseText: "{}" });
    await new Promise((resolve) => setImmediate(resolve));
    app.location.pathname = "/other";
    app.tick();
    expect(app.panel()!.hidden).toBe(true);
    expect(app.panel()!.style.display).toBe("none");
    app.refresh();
    expect(app.danmuRequests).toHaveLength(1);
    app.location.pathname = "/116864";
    app.tick();
    expect(app.panel()!.hidden).toBe(false);
    expect(app.panel()!.style.display).toBe("block");
    expect(app.danmuRequests).toHaveLength(2);
  });

  it("starts a fresh listener request when returning before the old request finishes", async () => {
    const app = boot();
    expect(app.danmuRequests).toHaveLength(1);

    app.location.pathname = "/other";
    app.tick();
    app.location.pathname = "/116864";
    app.tick();
    expect(app.danmuRequests).toHaveLength(2);

    app.danmuRequests[0].onload({ status: 200, responseText: JSON.stringify({ room: {
      collectorStatus: "listening", lastCheckedAt: "2026-09-14T12:00:00Z", lastMessageAt: null,
    } }) });
    await new Promise((resolve) => setImmediate(resolve));
    expect(app.panelText()).not.toContain("监听中");

    app.danmuRequests[1].onload({ status: 200, responseText: JSON.stringify({ room: {
      collectorStatus: "idle", lastCheckedAt: "2026-09-14T12:01:00Z", lastMessageAt: null,
    } }) });
    await new Promise((resolve) => setImmediate(resolve));
    expect(app.panelText()).toContain("待机");
  });
});
