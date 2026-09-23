import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const script = readFileSync("scripts/userscripts/niu123-huya-checkin.user.js", "utf8");
const TOKEN_KEY = "niu_live_checkin_token";
const DATE_KEY = "niu_live_checkin_last_success_date";
const token = "niu_live_test_token";
const today = "2026-09-14";

type FakeDomEvent = {
  type: string;
  bubbles: boolean;
  propagationStopped: boolean;
  stopPropagation: () => void;
};

type FakeElement = {
  id: string;
  textContent: string;
  className: string;
  title: string;
  tabIndex: number;
  disabled: boolean;
  style: { cssText: string; display: string };
  hidden: boolean;
  type: string;
  children: FakeElement[];
  attributes: Record<string, string>;
  onclick: ((event: FakeDomEvent) => void) | null;
  clickCount: number;
  lastClickStopped: boolean;
  appendChild: (child: FakeElement) => FakeElement;
  replaceChildren: (...children: FakeElement[]) => void;
  setAttribute: (name: string, value: string) => void;
  click: () => void;
  remove: () => void;
};

type FakeInput = FakeElement & {
  value: string;
  dispatchedEvents: Array<{ type: string; bubbles: boolean }>;
  focusCount: number;
  dispatchEvent: (event: FakeDomEvent) => boolean;
  focus: () => void;
};

type RequestOptions = {
  headers: Record<string, string>;
  onload: (response: { status: number; responseText: string }) => void;
  onerror: () => void;
  ontimeout: () => void;
  timeout: number;
  method: string;
  url: string;
  data?: string;
};

class FixedDate extends Date {
  constructor(...args: ConstructorParameters<typeof Date>) {
    if (args.length) super(...args);
    else super("2026-09-13T16:05:00.000Z");
  }
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

function realtimeTopPayload(content = "一分钟热词") {
  return {
    asOf: "2026-09-14T12:01:00Z",
    windows: [
      { window: "15s", items: [{ rank: 1, content, messageCount: 8 }] },
      { window: "1m", items: [{ rank: 1, content, messageCount: 12 }] },
      { window: "5m", items: [{ rank: 1, content: "五分钟热词", messageCount: 34 }] },
      { window: "10m", items: [{ rank: 1, content: "十分钟热词", messageCount: 56 }] },
    ],
  };
}

function boot(initial: Record<string, string> = {}, url = "https://www.huya.com/116864") {
  const values = new Map(Object.entries(initial));
  const requests: RequestOptions[] = [];
  const danmuRequests: RequestOptions[] = [];
  const menus = new Map<string, () => void>();
  const nodes = new Map<string, FakeElement>();
  const prompts: Array<string | null> = [];
  const intervals = new Map<number, () => void>();
  const timeouts: Array<{ delay: number; handler: () => void }> = [];
  const clipboardWrites: string[] = [];
  const gmClipboardWrites: string[] = [];
  const location = new URL(url);
  let clipboardFails = false;

  class EventImpl implements FakeDomEvent {
    bubbles: boolean;
    propagationStopped = false;

    constructor(public type: string, options?: { bubbles?: boolean }) {
      this.bubbles = options?.bubbles ?? false;
    }

    stopPropagation() {
      this.propagationStopped = true;
    }
  }

  class ElementImpl implements FakeElement {
    id = "";
    textContent = "";
    className = "";
    title = "";
    tabIndex = 0;
    disabled = false;
    style = { cssText: "", display: "" };
    hidden = false;
    type = "";
    children: FakeElement[] = [];
    attributes: Record<string, string> = {};
    onclick: ((event: FakeDomEvent) => void) | null = null;
    clickCount = 0;
    lastClickStopped = false;

    appendChild(child: FakeElement) {
      this.children.push(child);
      if (child.id) nodes.set(child.id, child);
      return child;
    }

    replaceChildren(...children: FakeElement[]) {
      this.children = children;
    }

    setAttribute(name: string, value: string) {
      this.attributes[name] = value;
    }

    click() {
      this.clickCount += 1;
      const event = new EventImpl("click", { bubbles: true });
      this.onclick?.(event);
      this.lastClickStopped = event.propagationStopped;
    }

    remove() {
      nodes.delete(this.id);
    }
  }

  class InputElementImpl extends ElementImpl implements FakeInput {
    private currentValue = "";
    dispatchedEvents: Array<{ type: string; bubbles: boolean }> = [];
    focusCount = 0;

    get value() {
      return this.currentValue;
    }

    set value(value: string) {
      this.currentValue = value;
    }

    dispatchEvent(event: FakeDomEvent) {
      this.dispatchedEvents.push({ type: event.type, bubbles: event.bubbles });
      return true;
    }

    focus() {
      this.focusCount += 1;
    }
  }

  const documentElement = new ElementImpl();
  const head = new ElementImpl();
  const body = new ElementImpl();
  const document = {
    getElementById: (id: string) => nodes.get(id) ?? null,
    querySelector: (selector: string) => selector.startsWith("#") ? nodes.get(selector.slice(1)) ?? null : null,
    createElement: () => new ElementImpl(),
    documentElement,
    head,
    body,
  };

  runInNewContext(script, {
    location,
    document,
    navigator: {
      clipboard: {
        writeText: async (value: string) => {
          clipboardWrites.push(value);
          if (clipboardFails) throw new Error("clipboard unavailable");
        },
      },
    },
    Date: FixedDate,
    Intl,
    console,
    Event: EventImpl,
    HTMLElement: ElementImpl,
    HTMLInputElement: InputElementImpl,
    GM_getValue: (key: string, fallback: string) => values.get(key) ?? fallback,
    GM_setValue: (key: string, value: string) => { values.set(key, value); },
    GM_deleteValue: (key: string) => { values.delete(key); },
    GM_registerMenuCommand: (name: string, handler: () => void) => { menus.set(name, handler); },
    GM_setClipboard: (value: string) => { gmClipboardWrites.push(value); },
    GM_xmlhttpRequest: (options: RequestOptions) => {
      if (options.url.includes("/api/v1/danmu/")) danmuRequests.push(options);
      else requests.push(options);
    },
    prompt: () => prompts.shift() ?? null,
    setTimeout: (handler: () => void, delay: number) => {
      timeouts.push({ handler, delay });
      return timeouts.length;
    },
    clearTimeout: () => {},
    setInterval: (handler: () => void, delay: number) => { intervals.set(delay, handler); },
  });

  function nodeText(node: FakeElement): string {
    return `${node.textContent}${node.children.map(nodeText).join("")}`;
  }

  function addInput() {
    const input = new InputElementImpl();
    input.id = "player-full-input-txt";
    body.appendChild(input);
    return input;
  }

  function addSendButton() {
    const button = new ElementImpl();
    button.id = "player-full-input-btn";
    body.appendChild(button);
    return button;
  }

  return {
    values,
    requests,
    danmuRequests,
    menus,
    prompts,
    location,
    intervals,
    clipboardWrites,
    gmClipboardWrites,
    head,
    addInput,
    addSendButton,
    failClipboard: () => { clipboardFails = true; },
    runTimeout: (delay: number) => {
      const index = timeouts.findIndex((timeout) => timeout.delay === delay);
      if (index >= 0) timeouts.splice(index, 1)[0].handler();
    },
    toast: () => nodes.get("niu-live-checkin-toast")?.textContent ?? "",
    panel: () => nodes.get("niu-live-danmu-panel"),
    panelText: () => {
      const panel = nodes.get("niu-live-danmu-panel");
      return panel ? nodeText(panel) : "";
    },
    tick: () => intervals.get(1500)?.(),
    poll: () => intervals.get(2000)?.(),
    replyDanmu: async (payload: unknown, status = 200, requestIndex = danmuRequests.length - 1) => {
      danmuRequests[requestIndex].onload({ status, responseText: JSON.stringify(payload) });
      await settle();
    },
    reply: async (status: number, newlyCheckedIn = true, requestIndex = requests.length - 1) => {
      requests[requestIndex].onload({ status, responseText: JSON.stringify({
        ok: true,
        newlyCheckedIn,
        checkin: { checkedInToday: true, totalDays: 128, lastCheckinDate: today },
        newHonors: [],
      }) });
      await settle();
    },
  };
}

function findByClass(root: FakeElement, className: string): FakeElement | undefined {
  if (root.className === className) return root;
  for (const child of root.children) {
    const match = findByClass(child, className);
    if (match) return match;
  }
  return undefined;
}

async function loadRanking(app: ReturnType<typeof boot>, content = "一分钟热词") {
  app.panel()!.children[0].click();
  await app.replyDanmu(realtimeTopPayload(content));
  return findByClass(app.panel()!, "niu-danmu-row")!;
}

describe("Huya live check-in userscript", () => {
  it("keeps metadata narrowly scoped and asks for only required permissions", () => {
    expect(script).toContain("// @version      1.5.0");
    expect(script).toContain("// @match        https://www.huya.com/116864*");
    expect(script).toContain("// @match        https://huya.com/116864*");
    expect(script).not.toContain("// @match        https://www.huya.com/*");
    for (const grant of [
      "GM_xmlhttpRequest", "GM_getValue", "GM_setValue", "GM_deleteValue", "GM_registerMenuCommand", "GM_setClipboard",
    ]) {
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
        await settle();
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
    app.requests[0].onload({ status: 200, responseText: "{\"ok\":true}" });
    await settle();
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

  it("removes live status polling and starts with the popular messages panel collapsed", () => {
    const app = boot({ [TOKEN_KEY]: token, [DATE_KEY]: today });
    const panel = app.panel()!;
    const toggle = panel.children[0];
    const details = panel.children[1];

    expect(script).not.toContain("/api/v1/danmu/live");
    expect(script).not.toContain("DANMU_LIVE_URL");
    expect(script).not.toContain("refreshDanmuLive");
    expect(app.panelText()).toContain("🐮 热门弹幕");
    expect(app.panelText()).not.toContain("🐮 弹幕监听");
    expect(details.hidden).toBe(true);
    expect(toggle.attributes["aria-expanded"]).toBe("false");
    expect(app.danmuRequests).toHaveLength(0);
    app.poll();
    app.poll();
    expect(app.danmuRequests).toHaveLength(0);
  });

  it("installs one translucent panel stylesheet and polls every two seconds only while expanded", async () => {
    const app = boot({ [TOKEN_KEY]: token, [DATE_KEY]: today });
    const panel = app.panel()!;
    const toggle = panel.children[0];
    const style = app.head.children.find((child) => child.id === "niu-live-danmu-panel-styles")!;

    expect(app.intervals.has(2000)).toBe(true);
    expect(app.intervals.has(5000)).toBe(false);
    expect(app.intervals.has(15000)).toBe(false);
    expect(style.textContent).toContain("background-color: rgba(35, 72, 58, .82)");
    expect(style.textContent).toContain("backdrop-filter: blur(8px)");
    expect(style.textContent).toContain("-webkit-backdrop-filter: blur(8px)");
    expect(style.textContent).toContain("background-color: rgba(35, 72, 58, .95)");
    expect(app.head.children.filter((child) => child.id === style.id)).toHaveLength(1);

    toggle.click();
    expect(app.danmuRequests).toHaveLength(1);
    expect(app.danmuRequests[0].url).toBe("https://niu123.net/api/v1/danmu/realtime-top-messages");
    expect(app.danmuRequests[0].headers.Authorization).toBeUndefined();
    app.poll();
    expect(app.danmuRequests).toHaveLength(1);
    await app.replyDanmu(realtimeTopPayload());
    app.poll();
    expect(app.danmuRequests).toHaveLength(2);
    await app.replyDanmu(realtimeTopPayload());
    toggle.click();
    app.poll();
    expect(app.danmuRequests).toHaveLength(2);
    toggle.click();
    expect(app.danmuRequests).toHaveLength(3);
  });

  it("renders structured rows safely and switches tabs without another request", async () => {
    const app = boot({ [TOKEN_KEY]: token, [DATE_KEY]: today });
    const unsafeContent = "完整原文 <script>不可执行</script>";
    const row = await loadRanking(app, unsafeContent);
    const details = app.panel()!.children[1];
    const tabs = details.children[1];

    expect(tabs.children).toHaveLength(3);
    expect(script).toContain('const TOP_WINDOWS = [["15s", "实时"], ["1m", "1 分钟"], ["5m", "5 分钟"], ["10m", "10 分钟"]];');
    expect(script).toContain('const DISPLAY_TOP_WINDOWS = [["1m", "1 分钟"], ["5m", "5 分钟"], ["10m", "10 分钟"]];');
    expect(tabs.children[0].textContent).toBe("1 分钟");
    expect(tabs.children[0].id).toBe("niu-live-danmu-panel-tab-1m");
    expect(tabs.children[1].textContent).toBe("5 分钟");
    expect(tabs.children[2].textContent).toBe("10 分钟");
    expect(tabs.children[0].attributes["aria-selected"]).toBe("true");
    expect(tabs.children.map((tab) => tab.textContent)).not.toContain("实时");
    expect(tabs.children.map((tab) => tab.textContent)).not.toContain("15s");
    expect(app.panelText()).toContain(unsafeContent);

    expect(row.children.map((child) => child.className)).toEqual([
      "niu-danmu-rank", "niu-danmu-content", "niu-danmu-count", "niu-danmu-actions",
    ]);
    expect(row.children[0].textContent).toBe("1");
    expect(row.children[1].textContent).toBe(unsafeContent);
    expect(row.children[2].textContent).toBe("12");
    expect(row.children[3].children.map((child) => child.textContent)).toEqual(["⧉", "➤"]);
    expect(app.panelText()).not.toContain("· 12 次");

    const requestCount = app.danmuRequests.length;
    tabs.children[1].click();
    expect(app.danmuRequests).toHaveLength(requestCount);
    expect(app.panelText()).toContain("五分钟热词");
    expect(app.panelText()).not.toContain(unsafeContent);
    tabs.children[2].click();
    expect(app.danmuRequests).toHaveLength(requestCount);
    expect(app.panelText()).toContain("十分钟热词");
  });

  it("fills the native Huya input with the complete message without sending", async () => {
    const app = boot({ [TOKEN_KEY]: token, [DATE_KEY]: today });
    const completeContent = "这是超过三十字也必须保持完整的热门弹幕正文，一二三四五六七八九十ABCDEFGHIJ";
    const input = app.addInput();
    const sendButton = app.addSendButton();
    const row = await loadRanking(app, completeContent);

    row.children[1].click();
    expect(input.value).toBe(completeContent);
    expect(input.dispatchedEvents).toEqual([
      { type: "input", bubbles: true },
      { type: "change", bubbles: true },
    ]);
    expect(input.focusCount).toBe(1);
    expect(sendButton.clickCount).toBe(0);
    expect(app.toast()).toContain("已填入虎牙输入框");
    expect(script).not.toContain("normalizeHuyaDanmuText");
    expect(script).not.toContain("slice(0, 30)");
  });

  it("copies the complete message with the browser clipboard and GM fallback", async () => {
    const app = boot({ [TOKEN_KEY]: token, [DATE_KEY]: today });
    const content = "复制时保留完整原始弹幕正文";
    const row = await loadRanking(app, content);
    const copy = row.children[3].children[0];

    expect(copy.title).toBe("复制弹幕");
    expect(copy.attributes["aria-label"]).toBe("复制弹幕");
    copy.click();
    await settle();
    expect(app.clipboardWrites).toEqual([content]);
    expect(app.gmClipboardWrites).toHaveLength(0);
    expect(copy.lastClickStopped).toBe(true);
    expect(app.toast()).toContain("已复制");

    app.failClipboard();
    copy.click();
    await settle();
    expect(app.gmClipboardWrites).toEqual([content]);
    expect(app.toast()).toContain("已复制");
  });

  it("writes the complete message and dynamically clicks the Huya send button after 60ms", async () => {
    const app = boot({ [TOKEN_KEY]: token, [DATE_KEY]: today });
    const content = "一键发送也保留完整原始弹幕正文";
    const input = app.addInput();
    const row = await loadRanking(app, content);
    const send = row.children[3].children[1];

    expect(send.title).toBe("发送弹幕");
    expect(send.attributes["aria-label"]).toBe("发送弹幕");
    send.click();
    expect(input.value).toBe(content);
    expect(input.dispatchedEvents).toEqual([
      { type: "input", bubbles: true },
      { type: "change", bubbles: true },
    ]);
    expect(input.focusCount).toBe(0);
    expect(send.lastClickStopped).toBe(true);

    const sendButton = app.addSendButton();
    expect(sendButton.clickCount).toBe(0);
    app.runTimeout(60);
    await settle();
    expect(sendButton.clickCount).toBe(1);
    expect(input.focusCount).toBe(0);
    expect(app.toast()).toContain("已提交发送");
    expect(app.toast()).not.toContain("发送成功");
  });

  it("handles missing Huya controls with toasts instead of uncaught errors", async () => {
    const app = boot({ [TOKEN_KEY]: token, [DATE_KEY]: today });
    const row = await loadRanking(app);

    expect(() => row.children[1].click()).not.toThrow();
    expect(app.toast()).toContain("未找到虎牙弹幕输入框");
    expect(() => row.children[3].children[1].click()).not.toThrow();
    expect(app.toast()).toContain("未找到虎牙弹幕输入框");

    app.addInput();
    row.children[3].children[1].click();
    app.runTimeout(60);
    await settle();
    expect(app.toast()).toContain("未找到虎牙发送按钮");
  });

  it("shows realtime errors safely and recovers on manual refresh", async () => {
    const app = boot({ [TOKEN_KEY]: token, [DATE_KEY]: today });
    app.menus.get("🔥 打开并刷新热门弹幕")!();
    expect(app.danmuRequests).toHaveLength(1);
    await app.replyDanmu({}, 429);
    expect(app.panelText()).toContain("请求过于频繁");

    const refresh = app.panel()!.children[1].children[0].children[1];
    refresh.click();
    expect(refresh.textContent).toBe("刷新中…");
    expect(app.danmuRequests).toHaveLength(2);
    await app.replyDanmu(realtimeTopPayload());
    expect(refresh.textContent).toBe("↻ 刷新");
    expect(app.panelText()).toContain("一分钟热词");
  });

  it("ignores an old response after navigation and starts one fresh request on return", async () => {
    const app = boot({ [TOKEN_KEY]: token, [DATE_KEY]: today });
    app.panel()!.children[0].click();
    expect(app.danmuRequests).toHaveLength(1);

    app.location.pathname = "/other";
    app.tick();
    expect(app.panel()!.hidden).toBe(true);
    expect(app.panel()!.style.display).toBe("none");
    app.poll();
    expect(app.danmuRequests).toHaveLength(1);

    app.location.pathname = "/116864";
    app.tick();
    expect(app.panel()!.hidden).toBe(false);
    expect(app.panel()!.style.display).toBe("block");
    expect(app.danmuRequests).toHaveLength(2);

    await app.replyDanmu(realtimeTopPayload("旧响应"), 200, 0);
    expect(app.panelText()).not.toContain("旧响应");
    await app.replyDanmu(realtimeTopPayload("新响应"), 200, 1);
    expect(app.panelText()).toContain("新响应");
  });

  it("uses only the realtime top endpoint and does not add unsupported observers", async () => {
    const app = boot({ [TOKEN_KEY]: token, [DATE_KEY]: today });
    app.panel()!.children[0].click();
    await app.replyDanmu(realtimeTopPayload());
    app.poll();

    expect(new Set(app.danmuRequests.map((request) => request.url))).toEqual(new Set([
      "https://niu123.net/api/v1/danmu/realtime-top-messages",
    ]));
    expect(script).not.toContain("MutationObserver");
    expect(script).not.toContain("innerHTML = item.content");
  });
});
