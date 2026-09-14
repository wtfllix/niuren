// ==UserScript==
// @name         三千牛棚 · 虎牙直播间自动打卡
// @namespace    https://niu123.net/
// @version      1.0.0
// @description  进入指定虎牙直播间时自动完成三千牛棚今日打卡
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
  const TOKEN_KEY = "niu_live_checkin_token";
  const LAST_SUCCESS_KEY = "niu_live_checkin_last_success_date";
  const TOAST_ID = "niu-live-checkin-toast";
  const DEBUG = false;
  let checkinInFlight = false;
  let forcedCheckinPending = false;
  let missingTokenNotified = false;
  let lastSeenUrl = location.href;
  let toastTimer;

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
    GM_registerMenuCommand("🗑 删除本地联动码", () => {
      deleteToken();
      showToast("已从当前浏览器删除联动码。\n如需彻底撤销，请前往三千牛棚账号页面关闭直播联动。");
    });
  }

  function main() {
    registerMenus();
    runAutoCheckin();
    // Only watches navigation after this narrowly matched script has loaded.
    setInterval(() => {
      if (location.href === lastSeenUrl) return;
      lastSeenUrl = location.href;
      runAutoCheckin();
    }, 1500);
  }

  main();
})();
