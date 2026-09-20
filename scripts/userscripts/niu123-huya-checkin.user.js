// ==UserScript==
// @name         三千牛棚 · 虎牙直播间自动打卡
// @namespace    https://niu123.net/
// @version      1.3.0
// @description  进入指定虎牙直播间时自动打卡，并查看弹幕实时热榜
// @match        https://www.huya.com/116864*
// @match        https://huya.com/116864*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_registerMenuCommand
// @connect      niu123.net
// @run-at       document-idle
// ==/UserScript==

(function () {
  "use strict";

  const API_URL = "https://niu123.net/api/account/check-in/live";
  const DANMU_LIVE_URL = "https://niu123.net/api/v1/danmu/live";
  const DANMU_MESSAGES_URL = "https://niu123.net/api/v1/danmu/messages";
  const DANMU_REALTIME_TOP_URL = "https://niu123.net/api/v1/danmu/realtime-top-messages";
  const TOKEN_KEY = "niu_live_checkin_token";
  const LAST_SUCCESS_KEY = "niu_live_checkin_last_success_date";
  const TOAST_ID = "niu-live-checkin-toast";
  const PANEL_ID = "niu-live-danmu-panel";
  const TOP_WINDOWS = [["1m", "最近 1 分钟"], ["5m", "最近 5 分钟"], ["10m", "最近 10 分钟"]];
  const DEBUG = false;
  let checkinInFlight = false;
  let forcedCheckinPending = false;
  let missingTokenNotified = false;
  let lastSeenUrl = location.href;
  let toastTimer;
  let danmuPanel = null;
  let liveInFlight = false;
  let messagesInFlight = false;
  let liveRequestVersion = 0;
  let messagesRequestVersion = 0;
  let realtimeTopInFlight = false;
  let realtimeTopRequestVersion = 0;
  let realtimeTopInFlightVersion = 0;
  let liveInFlightVersion = 0;
  let messagesInFlightVersion = 0;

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

  function createDanmuPanel() {
    const panel = document.createElement("aside");
    panel.id = PANEL_ID;
    panel.setAttribute("aria-label", "三千牛棚弹幕监听");
    const compactStyle = "all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483646;width:190px;box-sizing:border-box;color:#f8f5ed;background:#23483a;border:1px solid #c7a25a;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.28);font:13px/1.5 system-ui,sans-serif;";
    panel.style.cssText = compactStyle;

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-controls", `${PANEL_ID}-details`);
    toggle.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;box-sizing:border-box;padding:10px 12px;color:inherit;background:transparent;border:0;border-radius:12px;font:inherit;text-align:left;cursor:pointer;";
    const title = document.createElement("span");
    title.textContent = "🐮 弹幕监听";
    title.style.cssText = "font-weight:700;white-space:nowrap;";
    const compactStatus = document.createElement("span");
    compactStatus.textContent = "连接中";
    compactStatus.style.cssText = "color:#d8e4d8;font-size:11px;white-space:nowrap;";
    toggle.appendChild(title);
    toggle.appendChild(compactStatus);

    const details = document.createElement("div");
    details.id = `${PANEL_ID}-details`;
    details.hidden = true;
    details.style.cssText = "padding:0 14px 14px;border-top:1px solid rgba(255,255,255,.22);";
    const status = document.createElement("p");
    status.textContent = "正在读取监听状态…";
    status.style.cssText = "margin:12px 0 4px;font-weight:700;";
    const lastChecked = document.createElement("p");
    lastChecked.style.cssText = "margin:0 0 10px;color:#d8e4d8;font-size:11px;";
    const refresh = document.createElement("button");
    refresh.type = "button";
    refresh.textContent = "↻ 测试连接";
    refresh.style.cssText = "display:block;margin:10px 0 0 auto;padding:5px 8px;color:#f8f5ed;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.34);border-radius:7px;font:11px system-ui,sans-serif;cursor:pointer;";
    const messageTitle = document.createElement("p");
    messageTitle.textContent = "最近弹幕";
    messageTitle.style.cssText = "margin:10px 0 6px;font-weight:700;";
    const messages = document.createElement("ul");
    messages.style.cssText = "list-style:none;margin:0;padding:0;max-height:min(42vh,260px);overflow-y:auto;font-size:12px;";
    const rankingTitle = document.createElement("p");
    rankingTitle.textContent = "实时热榜";
    rankingTitle.style.cssText = "margin:12px 0 6px;font-weight:700;";
    const rankings = document.createElement("div");
    rankings.style.cssText = "display:grid;gap:10px;max-height:min(48vh,320px);overflow-y:auto;";
    details.appendChild(status);
    details.appendChild(lastChecked);
    details.appendChild(refresh);
    details.appendChild(messageTitle);
    details.appendChild(messages);
    details.appendChild(rankingTitle);
    details.appendChild(rankings);
    panel.appendChild(toggle);
    panel.appendChild(details);
    (document.body || document.documentElement).appendChild(panel);

    const view = { panel, compactStyle, toggle, compactStatus, details, status, lastChecked, refresh, messages, rankings, rankingTitle, expanded: false };
    refresh.onclick = () => {
      refresh.disabled = true;
      refresh.textContent = "连接中…";
      void Promise.all([refreshDanmuLive(), refreshDanmuMessages(), refreshDanmuRealtimeTop()]).finally(() => {
        refresh.disabled = false;
        refresh.textContent = "↻ 测试连接";
      });
    };
    toggle.onclick = () => {
      view.expanded = !view.expanded;
      details.hidden = !view.expanded;
      toggle.setAttribute("aria-expanded", String(view.expanded));
      panel.style.cssText = `${compactStyle}width:${view.expanded ? "min(340px,calc(100vw - 24px))" : "190px"};`;
      if (view.expanded) void Promise.all([refreshDanmuMessages(), refreshDanmuRealtimeTop()]);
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
    if (error?.status === 503) return "监听器暂时不可用，稍后自动重试";
    return fallback;
  }

  async function refreshDanmuLive() {
    if (!danmuPanel || !isTargetRoom() || (liveInFlight && liveInFlightVersion === liveRequestVersion)) return false;
    liveInFlight = true;
    const requestVersion = ++liveRequestVersion;
    liveInFlightVersion = requestVersion;
    try {
      const data = await requestDanmuJson(DANMU_LIVE_URL);
      if (requestVersion !== liveRequestVersion || !isTargetRoom()) return false;
      const room = data?.room;
      if (!room || !["listening", "idle", "degraded"].includes(room.collectorStatus)) throw new Error("弹幕状态格式暂时不可用");
      const labels = { listening: "监听中", idle: "待机", degraded: "连接波动" };
      danmuPanel.compactStatus.textContent = labels[room.collectorStatus];
      danmuPanel.status.textContent = `采集状态：${labels[room.collectorStatus]}`;
      danmuPanel.lastChecked.textContent = `服务检查：${formatDanmuTime(room.lastCheckedAt)} · 最近弹幕：${formatDanmuTime(room.lastMessageAt)}`;
      return true;
    } catch (error) {
      if (requestVersion !== liveRequestVersion || !isTargetRoom()) return false;
      danmuPanel.compactStatus.textContent = "服务不可用";
      danmuPanel.status.textContent = listenerErrorMessage(error, "弹幕服务暂时不可用，稍后自动重试");
      danmuPanel.lastChecked.textContent = "";
      return false;
    } finally {
      if (liveInFlightVersion === requestVersion) liveInFlight = false;
    }
  }

  async function refreshDanmuMessages() {
    if (!danmuPanel?.expanded || !isTargetRoom() || (messagesInFlight && messagesInFlightVersion === messagesRequestVersion)) return false;
    messagesInFlight = true;
    const requestVersion = ++messagesRequestVersion;
    messagesInFlightVersion = requestVersion;
    try {
      const data = await requestDanmuJson(DANMU_MESSAGES_URL);
      if (requestVersion !== messagesRequestVersion || !danmuPanel?.expanded || !isTargetRoom()) return false;
      if (!Array.isArray(data?.items)) throw new Error("弹幕列表格式暂时不可用");
      danmuPanel.messages.replaceChildren();
      const recent = data.items.filter((item) => item && typeof item.content === "string" && typeof item.occurredAt === "string").slice(0, 12);
      if (!recent.length) {
        const empty = document.createElement("li");
        empty.textContent = "暂无最近弹幕";
        danmuPanel.messages.appendChild(empty);
      }
      for (const item of recent) {
        const row = document.createElement("li");
        row.textContent = `${formatDanmuTime(item.occurredAt)} · ${item.content}`;
        row.style.cssText = "padding:6px 0;border-top:1px solid rgba(255,255,255,.14);overflow-wrap:anywhere;";
        danmuPanel.messages.appendChild(row);
      }
      return true;
    } catch (error) {
      if (requestVersion !== messagesRequestVersion || !danmuPanel?.expanded || !isTargetRoom()) return false;
      danmuPanel.messages.replaceChildren();
      const errorRow = document.createElement("li");
      errorRow.textContent = listenerErrorMessage(error, "最近弹幕暂时无法读取，稍后自动重试");
      danmuPanel.messages.appendChild(errorRow);
      return false;
    } finally {
      if (messagesInFlightVersion === requestVersion) messagesInFlight = false;
    }
  }

  function validRealtimeTopItem(item) {
    return item && Number.isInteger(item.rank) && item.rank > 0 &&
      typeof item.content === "string" && item.content.trim() &&
      Number.isSafeInteger(item.messageCount) && item.messageCount >= 0;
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
      danmuPanel.rankings.replaceChildren();
      for (const [windowKey, label] of TOP_WINDOWS) {
        const section = document.createElement("section");
        section.style.cssText = "padding:8px 0;border-top:1px solid rgba(255,255,255,.14);";
        const heading = document.createElement("strong");
        heading.textContent = label;
        section.appendChild(heading);
        const items = Array.isArray(windows.get(windowKey)?.items)
          ? windows.get(windowKey).items.filter(validRealtimeTopItem).slice(0, 10) : [];
        if (!items.length) {
          const empty = document.createElement("p");
          empty.textContent = "暂无弹幕";
          empty.style.cssText = "margin:4px 0 0;color:#d8e4d8;font-size:12px;";
          section.appendChild(empty);
        } else {
          const list = document.createElement("ol");
          list.style.cssText = "margin:4px 0 0;padding-left:22px;font-size:12px;";
          for (const item of items) {
            const row = document.createElement("li");
            row.textContent = `${item.content} · ${new Intl.NumberFormat("zh-CN").format(item.messageCount)} 次`;
            row.style.cssText = "padding:3px 0;overflow-wrap:anywhere;";
            list.appendChild(row);
          }
          section.appendChild(list);
        }
        danmuPanel.rankings.appendChild(section);
      }
      danmuPanel.rankingTitle.textContent = `实时热榜 · ${formatDanmuTime(data.asOf || data.generatedAt)}`;
      return true;
    } catch (error) {
      if (requestVersion !== realtimeTopRequestVersion || !danmuPanel?.expanded || !isTargetRoom()) return false;
      danmuPanel.rankingTitle.textContent = listenerErrorMessage(error, "实时热榜暂时无法读取，稍后自动重试");
      danmuPanel.rankings.replaceChildren();
      return false;
    } finally {
      if (realtimeTopInFlightVersion === requestVersion) realtimeTopInFlight = false;
    }
  }

  function syncDanmuPanel() {
    if (!isTargetRoom()) {
      liveRequestVersion += 1;
      messagesRequestVersion += 1;
      realtimeTopRequestVersion += 1;
      if (danmuPanel) {
        danmuPanel.panel.hidden = true;
        danmuPanel.panel.style.display = "none";
      }
      return;
    }
    if (!danmuPanel) danmuPanel = createDanmuPanel();
    danmuPanel.panel.hidden = false;
    danmuPanel.panel.style.display = "block";
    void refreshDanmuLive();
    if (danmuPanel.expanded) void refreshDanmuMessages();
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
    GM_registerMenuCommand("📡 测试弹幕监听连接", () => {
      if (!isTargetRoom()) {
        showToast("请先进入指定虎牙直播间，再测试弹幕监听连接");
        return;
      }
      if (!danmuPanel) syncDanmuPanel();
      if (danmuPanel) {
        danmuPanel.expanded = true;
        danmuPanel.details.hidden = false;
        danmuPanel.toggle.setAttribute("aria-expanded", "true");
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
      if (!isTargetRoom()) return;
      void refreshDanmuLive();
      if (danmuPanel?.expanded) {
        void refreshDanmuMessages();
        void refreshDanmuRealtimeTop();
      }
    }, 15000);
  }

  main();
})();
