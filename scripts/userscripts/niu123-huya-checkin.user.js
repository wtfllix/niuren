// ==UserScript==
// @name         三千牛棚 · 虎牙直播间自动打卡
// @namespace    https://niu123.net/
// @version      1.5.0
// @description  进入指定虎牙直播间时自动打卡，并查看弹幕实时热榜
// @match        https://www.huya.com/116864*
// @match        https://huya.com/116864*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_registerMenuCommand
// @grant        GM_setClipboard
// @connect      niu123.net
// @run-at       document-idle
// ==/UserScript==

(function () {
  "use strict";

  const API_URL = "https://niu123.net/api/account/check-in/live";
  const DANMU_REALTIME_TOP_URL = "https://niu123.net/api/v1/danmu/realtime-top-messages";
  const TOKEN_KEY = "niu_live_checkin_token";
  const LAST_SUCCESS_KEY = "niu_live_checkin_last_success_date";
  const TOAST_ID = "niu-live-checkin-toast";
  const PANEL_ID = "niu-live-danmu-panel";
  const PANEL_STYLE_ID = `${PANEL_ID}-styles`;
  const TOP_WINDOWS = [["15s", "实时"], ["1m", "1 分钟"], ["5m", "5 分钟"], ["10m", "10 分钟"]];
  const DISPLAY_TOP_WINDOWS = [["1m", "1 分钟"], ["5m", "5 分钟"], ["10m", "10 分钟"]];
  const DEBUG = false;
  let checkinInFlight = false;
  let forcedCheckinPending = false;
  let missingTokenNotified = false;
  let lastSeenUrl = location.href;
  let toastTimer;
  let danmuPanel = null;
  let realtimeTopInFlight = false;
  let realtimeTopRequestVersion = 0;
  let realtimeTopInFlightVersion = 0;

  function debug(message) {
    if (DEBUG) console.info(`[NIU Checkin] ${message}`);
  }

  function getBeijingDate() {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return `${values.year}-${values.month}-${values.day}`;
  }

  function getToken() {
    return GM_getValue(TOKEN_KEY, "");
  }

  function saveToken(token) {
    GM_setValue(TOKEN_KEY, token);
    GM_deleteValue(LAST_SUCCESS_KEY);
    missingTokenNotified = false;
  }

  function deleteToken() {
    GM_deleteValue(TOKEN_KEY);
    GM_deleteValue(LAST_SUCCESS_KEY);
  }

  function showToast(message) {
    const oldToast = document.getElementById(TOAST_ID);
    if (oldToast) oldToast.remove();
    if (toastTimer) clearTimeout(toastTimer);
    const toast = document.createElement("div");
    toast.id = TOAST_ID;
    toast.textContent = `🐮 三千牛棚\n\n${message}`;
    toast.style.cssText = "position:fixed;top:20px;right:20px;z-index:2147483647;max-width:min(320px,calc(100vw - 40px));padding:14px 18px;color:#fff;background:#294d3d;border:1px solid #c7a25a;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.25);font:14px/1.6 system-ui,sans-serif;white-space:pre-line;overflow-wrap:anywhere;pointer-events:none;";
    (document.body || document.documentElement).appendChild(toast);
    toastTimer = setTimeout(() => toast.remove(), 5000);
  }

  function installDanmuPanelStyles() {
    if (document.getElementById(PANEL_STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = PANEL_STYLE_ID;
    style.textContent = `
      #${PANEL_ID} {
        background-color: rgba(35, 72, 58, .82) !important;
        backdrop-filter: blur(8px) !important;
        -webkit-backdrop-filter: blur(8px) !important;
        transition: background-color .18s ease, box-shadow .18s ease !important;
      }
      #${PANEL_ID}:hover {
        background-color: rgba(35, 72, 58, .95) !important;
        box-shadow: 0 10px 30px rgba(0, 0, 0, .34) !important;
      }
      .niu-danmu-row {
        display: grid;
        grid-template-columns: 20px minmax(0, 1fr) minmax(24px, auto) 48px;
        align-items: center;
        gap: 6px;
        min-width: 0;
        padding: 5px 4px;
        border-top: 1px solid rgba(255, 255, 255, .12);
        border-radius: 6px;
        transition: background-color .14s ease;
      }
      .niu-danmu-row:hover,
      .niu-danmu-row:focus-within {
        background: rgba(255, 255, 255, .06);
      }
      .niu-danmu-rank {
        color: #d8e4d8;
        font-variant-numeric: tabular-nums;
        text-align: right;
      }
      .niu-danmu-content {
        min-width: 0;
        margin: 0;
        padding: 3px 0;
        overflow-wrap: anywhere;
        color: inherit;
        background: transparent;
        border: 0;
        border-radius: 4px;
        font: inherit;
        line-height: 1.4;
        text-align: left;
        cursor: pointer;
      }
      .niu-danmu-content:hover {
        color: #fff4cf;
      }
      .niu-danmu-content:focus-visible,
      .niu-danmu-action:focus-visible {
        outline: 2px solid #f1dfb1;
        outline-offset: 1px;
      }
      .niu-danmu-count {
        color: #d8e4d8;
        font-variant-numeric: tabular-nums;
        text-align: right;
        white-space: nowrap;
      }
      .niu-danmu-actions {
        display: flex;
        width: 48px;
        justify-content: flex-end;
        gap: 3px;
        opacity: 0;
        visibility: hidden;
        pointer-events: none;
        transition: opacity .14s ease;
      }
      .niu-danmu-row:hover .niu-danmu-actions,
      .niu-danmu-row:focus-within .niu-danmu-actions {
        opacity: 1;
        visibility: visible;
        pointer-events: auto;
      }
      .niu-danmu-action {
        width: 22px;
        height: 22px;
        margin: 0;
        padding: 0;
        color: #f8f5ed;
        background: rgba(255, 255, 255, .08);
        border: 1px solid rgba(255, 255, 255, .18);
        border-radius: 5px;
        font: 12px/20px system-ui, sans-serif;
        text-align: center;
        cursor: pointer;
      }
      .niu-danmu-action:hover {
        background: rgba(255, 255, 255, .2);
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function createDanmuPanel() {
    if (document.getElementById(PANEL_ID)) return null;
    installDanmuPanelStyles();
    const panel = document.createElement("aside");
    panel.id = PANEL_ID;
    panel.setAttribute("aria-label", "三千牛棚热门弹幕");
    const compactStyle = "all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483646;width:190px;box-sizing:border-box;color:#f8f5ed;border:1px solid #c7a25a;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.28);font:13px/1.5 system-ui,sans-serif;";
    panel.style.cssText = compactStyle;

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-controls", `${PANEL_ID}-details`);
    toggle.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;box-sizing:border-box;padding:10px 12px;color:inherit;background:transparent;border:0;border-radius:12px;font:inherit;text-align:left;cursor:pointer;";
    const title = document.createElement("span");
    title.textContent = "🐮 热门弹幕";
    title.style.cssText = "font-weight:700;white-space:nowrap;";
    const toggleHint = document.createElement("span");
    toggleHint.textContent = "›";
    toggleHint.setAttribute("aria-hidden", "true");
    toggleHint.style.cssText = "color:#d8e4d8;font-size:18px;line-height:1;white-space:nowrap;";
    toggle.appendChild(title);
    toggle.appendChild(toggleHint);

    const details = document.createElement("div");
    details.id = `${PANEL_ID}-details`;
    details.hidden = true;
    details.style.cssText = "padding:12px 14px 14px;border-top:1px solid rgba(255,255,255,.22);";
    const rankingHeader = document.createElement("div");
    rankingHeader.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 10px;";
    const rankingTitle = document.createElement("p");
    rankingTitle.style.cssText = "margin:0;font-weight:700;";
    const rankingLabel = document.createElement("span");
    rankingLabel.textContent = "实时热榜";
    const rankingUpdatedAt = document.createElement("span");
    rankingUpdatedAt.style.cssText = "color:#d8e4d8;font-size:10px;font-weight:400;";
    rankingTitle.appendChild(rankingLabel);
    rankingTitle.appendChild(rankingUpdatedAt);
    const refresh = document.createElement("button");
    refresh.type = "button";
    refresh.textContent = "↻ 刷新";
    refresh.style.cssText = "padding:4px 8px;color:#f8f5ed;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.34);border-radius:7px;font:11px system-ui,sans-serif;cursor:pointer;";
    rankingHeader.appendChild(rankingTitle);
    rankingHeader.appendChild(refresh);

    const tabs = document.createElement("div");
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "弹幕热榜统计时段");
    tabs.style.cssText = "display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;margin:0 0 10px;padding:3px;background:rgba(0,0,0,.16);border-radius:9px;";
    const tabButtons = new Map();
    for (const [windowKey, label] of DISPLAY_TOP_WINDOWS) {
      const tab = document.createElement("button");
      tab.type = "button";
      tab.id = `${PANEL_ID}-tab-${windowKey}`;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-controls", `${PANEL_ID}-tabpanel`);
      tab.textContent = label;
      tabs.appendChild(tab);
      tabButtons.set(windowKey, tab);
    }

    const rankings = document.createElement("div");
    rankings.id = `${PANEL_ID}-tabpanel`;
    rankings.setAttribute("role", "tabpanel");
    rankings.style.cssText = "min-height:42px;max-height:min(55vh,360px);overflow-y:auto;";
    details.appendChild(rankingHeader);
    details.appendChild(tabs);
    details.appendChild(rankings);
    panel.appendChild(toggle);
    panel.appendChild(details);
    (document.body || document.documentElement).appendChild(panel);

    const view = {
      panel, compactStyle, toggle, toggleHint, details, refresh, rankings, rankingUpdatedAt, tabButtons,
      activeWindow: DISPLAY_TOP_WINDOWS[0][0], realtimeWindows: new Map(), expanded: false,
    };
    for (const [windowKey, tab] of tabButtons) {
      tab.onclick = () => {
        view.activeWindow = windowKey;
        renderRealtimeTop(view);
      };
    }
    renderRealtimeTop(view);
    refresh.onclick = () => {
      refresh.disabled = true;
      refresh.textContent = "刷新中…";
      void refreshDanmuRealtimeTop().finally(() => {
        refresh.disabled = false;
        refresh.textContent = "↻ 刷新";
      });
    };
    toggle.onclick = () => {
      view.expanded = !view.expanded;
      details.hidden = !view.expanded;
      toggle.setAttribute("aria-expanded", String(view.expanded));
      toggleHint.textContent = view.expanded ? "⌄" : "›";
      panel.style.cssText = `${compactStyle}width:${view.expanded ? "min(340px,calc(100vw - 24px))" : "190px"};`;
      if (view.expanded) void refreshDanmuRealtimeTop();
    };
    return view;
  }

  function formatDanmuTime(value) {
    if (!value || Number.isNaN(new Date(value).getTime())) return "暂无";
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
    }).format(new Date(value));
  }

  function requestDanmuJson(url) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: "GET", url, headers: { Accept: "application/json" }, timeout: 10000,
        onload(response) {
          let payload;
          try { payload = JSON.parse(response.responseText); } catch { payload = null; }
          if (response.status !== 200) {
            const error = new Error(payload?.error?.message || "弹幕服务暂时不可用");
            error.status = response.status;
            error.code = payload?.error?.code;
            return reject(error);
          }
          if (!payload) return reject(new Error("弹幕数据格式暂时不可用"));
          resolve(payload);
        },
        onerror() { reject(new Error("弹幕服务连接失败")); },
        ontimeout() { reject(new Error("弹幕服务连接超时")); },
      });
    });
  }

  function listenerErrorMessage(error, fallback) {
    if (error?.status === 429) return "请求过于频繁，请稍后再试";
    if (error?.status === 503) return "热门弹幕暂时不可用，稍后自动重试";
    return fallback;
  }

  function getHuyaDanmuControls() {
    return {
      input: document.querySelector("#player-full-input-txt"),
      sendButton: document.querySelector("#player-full-input-btn"),
    };
  }

  function setHuyaDanmuInputValue(content) {
    if (typeof content !== "string" || !content.trim()) return null;
    const { input } = getHuyaDanmuControls();
    if (!(input instanceof HTMLInputElement)) return null;
    const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (!valueSetter) return null;
    valueSetter.call(input, content);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return input;
  }

  function fillHuyaDanmuInput(content) {
    const input = setHuyaDanmuInputValue(content);
    if (!input) {
      showToast("未找到虎牙弹幕输入框");
      return false;
    }
    input.focus();
    showToast("已填入虎牙输入框");
    return true;
  }

  async function copyHuyaDanmu(content) {
    if (typeof content !== "string" || !content.trim()) {
      showToast("复制失败");
      return false;
    }
    try {
      await navigator.clipboard.writeText(content);
      showToast("已复制");
      return true;
    } catch {
      try {
        await Promise.resolve(GM_setClipboard(content));
        showToast("已复制");
        return true;
      } catch {
        showToast("复制失败");
        return false;
      }
    }
  }

  async function sendHuyaDanmu(content) {
    const input = setHuyaDanmuInputValue(content);
    if (!input) {
      showToast("未找到虎牙弹幕输入框");
      return false;
    }
    await new Promise((resolve) => setTimeout(resolve, 60));
    const { sendButton } = getHuyaDanmuControls();
    if (!(sendButton instanceof HTMLElement)) {
      showToast("未找到虎牙发送按钮");
      return false;
    }
    sendButton.click();
    showToast("已提交发送");
    return true;
  }

  function validRealtimeTopItem(item) {
    return item && Number.isInteger(item.rank) && item.rank > 0 &&
      typeof item.content === "string" && item.content.trim() &&
      Number.isSafeInteger(item.messageCount) && item.messageCount >= 0;
  }

  function createRealtimeTopRow(item) {
    const row = document.createElement("li");
    row.className = "niu-danmu-row";

    const rank = document.createElement("span");
    rank.className = "niu-danmu-rank";
    rank.textContent = String(item.rank);

    const content = document.createElement("button");
    content.type = "button";
    content.className = "niu-danmu-content";
    content.textContent = item.content;
    content.title = "填入虎牙弹幕输入框";
    content.setAttribute("aria-label", `填入虎牙弹幕输入框：${item.content}`);
    content.onclick = () => { fillHuyaDanmuInput(item.content); };

    const count = document.createElement("span");
    count.className = "niu-danmu-count";
    count.textContent = new Intl.NumberFormat("zh-CN").format(item.messageCount);

    const actions = document.createElement("span");
    actions.className = "niu-danmu-actions";

    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "niu-danmu-action";
    copy.textContent = "⧉";
    copy.title = "复制弹幕";
    copy.setAttribute("aria-label", "复制弹幕");
    copy.onclick = (event) => {
      event.stopPropagation();
      void copyHuyaDanmu(item.content);
    };

    const send = document.createElement("button");
    send.type = "button";
    send.className = "niu-danmu-action";
    send.textContent = "➤";
    send.title = "发送弹幕";
    send.setAttribute("aria-label", "发送弹幕");
    send.onclick = (event) => {
      event.stopPropagation();
      void sendHuyaDanmu(item.content);
    };

    actions.appendChild(copy);
    actions.appendChild(send);
    row.appendChild(rank);
    row.appendChild(content);
    row.appendChild(count);
    row.appendChild(actions);
    return row;
  }

  function renderRealtimeTop(view = danmuPanel) {
    if (!view) return;
    const activeTabStyle = "padding:6px 4px;color:#23483a;background:#f1dfb1;border:0;border-radius:7px;font:600 12px system-ui,sans-serif;cursor:pointer;";
    const inactiveTabStyle = "padding:6px 4px;color:#d8e4d8;background:transparent;border:0;border-radius:7px;font:600 12px system-ui,sans-serif;cursor:pointer;";
    for (const [windowKey, tab] of view.tabButtons) {
      const selected = windowKey === view.activeWindow;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      tab.style.cssText = selected ? activeTabStyle : inactiveTabStyle;
    }
    view.rankings.setAttribute("aria-labelledby", `${PANEL_ID}-tab-${view.activeWindow}`);
    view.rankings.replaceChildren();
    const activeWindow = view.realtimeWindows.get(view.activeWindow);
    const items = Array.isArray(activeWindow?.items)
      ? activeWindow.items.filter(validRealtimeTopItem).slice(0, 10) : [];
    if (!items.length) {
      const empty = document.createElement("p");
      empty.textContent = "该时段暂无弹幕";
      empty.style.cssText = "margin:8px 0;color:#d8e4d8;font-size:12px;text-align:center;";
      view.rankings.appendChild(empty);
      return;
    }
    const list = document.createElement("ol");
    list.style.cssText = "list-style:none;margin:0;padding:0;font-size:12px;";
    for (const item of items) {
      list.appendChild(createRealtimeTopRow(item));
    }
    view.rankings.appendChild(list);
  }

  async function refreshDanmuRealtimeTop() {
    if (!danmuPanel?.expanded || !isTargetRoom() ||
        (realtimeTopInFlight && realtimeTopInFlightVersion === realtimeTopRequestVersion)) return false;
    realtimeTopInFlight = true;
    const requestVersion = ++realtimeTopRequestVersion;
    realtimeTopInFlightVersion = requestVersion;
    try {
      const data = await requestDanmuJson(DANMU_REALTIME_TOP_URL);
      if (requestVersion !== realtimeTopRequestVersion || !danmuPanel?.expanded || !isTargetRoom()) return false;
      if (!Array.isArray(data?.windows)) throw new Error("实时热榜格式暂时不可用");
      const windows = new Map(data.windows
        .filter((item) => item && TOP_WINDOWS.some(([key]) => key === item.window))
        .map((item) => [item.window, item]));
      danmuPanel.realtimeWindows = windows;
      danmuPanel.rankingUpdatedAt.textContent = ` · 更新 ${formatDanmuTime(data.asOf || data.generatedAt)}`;
      renderRealtimeTop();
      return true;
    } catch (error) {
      if (requestVersion !== realtimeTopRequestVersion || !danmuPanel?.expanded || !isTargetRoom()) return false;
      danmuPanel.rankingUpdatedAt.textContent = ` · ${listenerErrorMessage(error, "暂时无法读取，稍后自动重试")}`;
      danmuPanel.rankings.replaceChildren();
      return false;
    } finally {
      if (realtimeTopInFlightVersion === requestVersion) realtimeTopInFlight = false;
    }
  }

  function syncDanmuPanel() {
    if (!isTargetRoom()) {
      realtimeTopRequestVersion += 1;
      if (danmuPanel) {
        danmuPanel.panel.hidden = true;
        danmuPanel.panel.style.display = "none";
      }
      return;
    }
    if (!danmuPanel) {
      const createdPanel = createDanmuPanel();
      if (!createdPanel) return;
      danmuPanel = createdPanel;
    }
    danmuPanel.panel.hidden = false;
    danmuPanel.panel.style.display = "block";
    if (danmuPanel.expanded) void refreshDanmuRealtimeTop();
  }

  function checkIn(token) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: "POST",
        url: API_URL,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        data: "{}",
        timeout: 12000,
        onload(response) {
          if (response.status !== 200) {
            reject({ kind: "http", status: response.status });
            return;
          }
          try {
            const result = JSON.parse(response.responseText);
            if (result.ok !== true || typeof result.newlyCheckedIn !== "boolean" ||
                result.checkin?.checkedInToday !== true || !Number.isInteger(result.checkin.totalDays) ||
                !/^\d{4}-\d{2}-\d{2}$/.test(result.checkin.lastCheckinDate)) {
              throw new Error("Invalid check-in response");
            }
            resolve(result);
          } catch {
            reject({ kind: "response" });
          }
        },
        onerror() { reject({ kind: "network" }); },
        ontimeout() { reject({ kind: "timeout" }); },
      });
    });
  }

  function isTargetRoom() {
    return location.protocol === "https:" &&
      (location.hostname === "www.huya.com" || location.hostname === "huya.com") &&
      /^\/116864\/?$/.test(location.pathname);
  }

  async function runCheckin({ force = false } = {}) {
    if (!isTargetRoom()) return;
    if (checkinInFlight) {
      if (force) forcedCheckinPending = true;
      return;
    }
    const token = getToken();
    if (!token) {
      if (!missingTokenNotified) {
        showToast("直播自动打卡尚未绑定\n请在 Tampermonkey 菜单中选择「🐮 绑定 / 更换三千牛棚联动码」");
        missingTokenNotified = true;
      }
      return;
    }
    const today = getBeijingDate();
    if (!force && GM_getValue(LAST_SUCCESS_KEY, "") === today) {
      debug("already completed today");
      return;
    }

    checkinInFlight = true;
    try {
      const result = await checkIn(token);
      if (getToken() !== token) return;
      // The server's Shanghai date is authoritative if midnight passes during the request.
      GM_setValue(LAST_SUCCESS_KEY, result.checkin.lastCheckinDate);
      const status = result.newlyCheckedIn ? "今日直播间打卡成功 ✓" : "今天已经打过卡啦";
      const honors = Array.isArray(result.newHonors) && result.newHonors.length
        ? `\n🏅 解锁新荣誉：${result.newHonors.join("、")}` : "";
      showToast(`${force ? "连接正常\n" : ""}${status}\n累计签到 ${result.checkin.totalDays} 天${honors}`);
    } catch (error) {
      if (getToken() !== token) return;
      if (error.kind === "http" && error.status === 401) {
        deleteToken();
        showToast("直播联动码已失效\n请前往三千牛棚账号页重新生成并绑定联动码");
      } else {
        debug(error.kind === "http" ? `request failed: ${error.status}` : `request failed: ${error.kind}`);
        showToast("打卡暂时失败\n稍后重新进入直播间即可重试");
      }
    } finally {
      checkinInFlight = false;
      if (forcedCheckinPending && getToken()) {
        forcedCheckinPending = false;
        void runCheckin({ force: true });
      } else {
        forcedCheckinPending = false;
        if (getToken() && getToken() !== token) void runAutoCheckin();
      }
    }
  }

  function runAutoCheckin() {
    void runCheckin();
  }

  function registerMenus() {
    GM_registerMenuCommand("🐮 绑定 / 更换三千牛棚联动码", () => {
      const input = prompt("请粘贴三千牛棚账号页生成的直播联动码：");
      if (input === null) return;
      const token = input.trim();
      if (!token.startsWith("niu_live_") || token.length <= "niu_live_".length) {
        showToast("联动码格式不正确");
        return;
      }
      saveToken(token);
      showToast("三千牛棚绑定成功");
      runAutoCheckin();
    });
    GM_registerMenuCommand("🔗 测试三千牛棚连接", () => { void runCheckin({ force: true }); });
    GM_registerMenuCommand("🔥 打开并刷新热门弹幕", () => {
      if (!isTargetRoom()) {
        showToast("请先进入指定虎牙直播间，再打开热门弹幕");
        return;
      }
      if (!danmuPanel) syncDanmuPanel();
      if (danmuPanel) {
        danmuPanel.expanded = true;
        danmuPanel.details.hidden = false;
        danmuPanel.toggle.setAttribute("aria-expanded", "true");
        danmuPanel.toggleHint.textContent = "⌄";
        danmuPanel.panel.style.cssText = `${danmuPanel.compactStyle}width:min(340px,calc(100vw - 24px));`;
        danmuPanel.refresh.click();
      }
    });
    GM_registerMenuCommand("🗑 删除本地联动码", () => {
      deleteToken();
      showToast("已从当前浏览器删除联动码。\n如需彻底撤销，请前往三千牛棚账号页面关闭直播联动。");
    });
  }

  function main() {
    registerMenus();
    syncDanmuPanel();
    runAutoCheckin();
    // Only watches navigation after this narrowly matched script has loaded.
    setInterval(() => {
      if (location.href === lastSeenUrl) return;
      lastSeenUrl = location.href;
      syncDanmuPanel();
      runAutoCheckin();
    }, 1500);
    setInterval(() => {
      if (isTargetRoom() && danmuPanel?.expanded) void refreshDanmuRealtimeTop();
    }, 2000);
  }

  main();
})();
