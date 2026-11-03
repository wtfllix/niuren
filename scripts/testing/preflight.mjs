import { access } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

const guide = "参阅 TESTING.md 与 docs/testing/KNOWN_ISSUES.md。";

export class PreflightError extends Error {
  constructor(code, message, next) {
    super(`[preflight:${code}] ${message} 下一步：${next} ${guide}`);
    this.name = "PreflightError";
    this.code = code;
  }
}

// Never append raw errors: browser logs and fetch URLs can contain credentials.
export function classifyFailure(error) {
  if (error instanceof PreflightError) return error;
  const parts = [];
  const queue = [error], seen = new Set();
  while (queue.length && seen.size < 20) {
    const current = queue.shift();
    if (!current || seen.has(current)) continue;
    seen.add(current);
    parts.push(String(current.code ?? ""), String(current.message ?? ""));
    queue.push(current.cause, ...(Array.isArray(current.errors) ? current.errors : []));
  }
  const text = parts.join(" ");
  if (/EPERM|EACCES|Operation not permitted|zygote_host|sandbox_host|namespace.*failed/i.test(text)) {
    return new PreflightError("PERMISSION", "执行环境拒绝监听、访问或浏览器启动。", "检查沙箱/系统权限，按执行环境规则申请所需权限；不要修改业务代码或加入降低安全性的启动参数。");
  }
  if (/EADDRINUSE/.test(text)) return new PreflightError("PORT_IN_USE", "测试端口已被占用。", "核对监听服务身份；匹配时复用，否则按入口说明选择端口，不要盲目终止进程。");
  if (/ECONNREFUSED|ERR_CONNECTION_REFUSED/.test(text)) return new PreflightError("CONNECTION_REFUSED", "目标服务不可连接。", "核对入口 URL、端口及服务进程，按文档启动对应服务。");
  if (/ECONNRESET|UND_ERR_SOCKET/.test(text)) return new PreflightError("CONNECTION_RESET", "目标连接被重置或提前关闭。", "检查目标监听进程、代理与执行环境网络限制，再检查服务日志。");
  if (/ENOTFOUND|EAI_AGAIN/.test(text)) return new PreflightError("DNS", "测试服务名称无法解析。", "检查测试地址、DNS 与执行环境网络配置。");
  if (/Executable doesn't exist/.test(text)) return new PreflightError("BROWSER_MISSING", "测试浏览器未安装或版本不匹配。", "按 TESTING.md 安装对应浏览器。");
  if (/Timeout|timed out|aborted/i.test(text)) return new PreflightError("NOT_READY", "服务或页面未在限定时间内就绪。", "检查服务日志、HTTP 响应及测试身份，不要无限增加等待时间。");
  return new PreflightError("EXECUTION", "测试执行失败（原始错误未输出，避免泄露配置）。", "检查本机测试日志和失败断言，定位原因后定向验证。");
}

export function requireEnvironment(names, env = process.env) {
  for (const name of names) {
    if (typeof env[name] !== "string" || !env[name].trim()) {
      throw new PreflightError("ENV_MISSING", `缺少必需环境变量 ${name}。`, "定位入口规定的配置来源并确认测试/服务进程均已加载；不得填入虚构值绕过检查。");
    }
  }
}

export function requireArgument(value, { name, validate = () => true }) {
  if (typeof value !== "string" || !value.trim() || !validate(value)) {
    throw new PreflightError("ARGUMENT", `必需参数 ${name} 缺失或格式不符。`, "使用 TESTING.md 中该入口的参数，不要猜测参数值。");
  }
  return value;
}

export async function requirePaths(paths) {
  for (const { path, label, next } of paths) {
    try { await access(path); }
    catch (error) {
      if (error.code !== "ENOENT") throw classifyFailure(error);
      throw new PreflightError("DEPENDENCY", `缺少${label}。`, next);
    }
  }
}

export function targetURL(value, { localOnly = true } = {}) {
  let url;
  try { url = new URL(value); } catch { /* Do not echo malformed input. */ }
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash || (url.pathname !== "/")) {
    throw new PreflightError("TARGET", "测试基址必须是无凭据、查询参数和路径的 HTTP(S) origin。", "核对入口 URL 配置。");
  }
  if (localOnly && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    throw new PreflightError("TARGET", "此测试仅接受本机服务。", "使用对应本地入口，避免误测生产服务。");
  }
  return url;
}

function loginPath(url) { return /\/(?:login|sign-in|signin)(?:\/|$)/i.test(new URL(url).pathname); }
function loginBody(body) { return /社区登录未完成，请返回主站重试/.test(body); }
function errorBody(body) { return /id=["']__next_error__["']|<title>\s*(?:500|Internal Server Error|Application error)/i.test(body); }

// GET probes inspect the application response, not just the TCP listener. Redirects
// are explicit and same-origin; login redirects are allowed only when requested.
export async function checkHttp({ baseURL, path = "/", type = "html", statuses = [200],
  validate, allowLogin = false, allowRedirects = false, timeoutMs = 5000,
  readyTimeoutMs = 0, fetchImpl = fetch }) {
  const base = targetURL(baseURL);
  let current = new URL(path, base);
  if (current.origin !== base.origin || current.username || current.password) throw new PreflightError("TARGET", "探针必须与测试服务同源且不含凭据。", "核对探针路径。");
  const deadline = Date.now() + readyTimeoutMs;
  for (;;) {
    const remaining = readyTimeoutMs ? Math.max(1, deadline - Date.now()) : timeoutMs;
    const signal = AbortSignal.timeout(Math.min(timeoutMs, remaining));
    try {
      for (let redirects = 0; ; redirects++) {
        const response = await fetchImpl(current, { redirect: "manual", signal });
        if ([301, 302, 303, 307, 308].includes(response.status)) {
          const location = response.headers.get("location");
          const next = location ? new URL(location, current) : null;
          await response.body?.cancel();
          if (!next || next.origin !== base.origin || next.username || next.password || redirects >= 4) {
            throw new PreflightError("REDIRECT", "服务返回不适合此测试的重定向。", "核对服务身份、认证基址及重定向配置。");
          }
          if (loginPath(next) && !allowLogin) throw new PreflightError("IDENTITY", "请求被重定向至登录页。", "准备入口要求的测试身份；匿名登录页测试须显式允许此重定向。");
          if (!allowRedirects) throw new PreflightError("REDIRECT", "此入口未声明允许重定向。", "核对测试路径和预期登录流程。");
          current = next;
          continue;
        }
        const contentType = response.headers.get("content-type") ?? "";
        const body = await response.text();
        if (!allowLogin && ([401, 403].includes(response.status) || loginPath(current) || loginBody(body))) {
          throw new PreflightError("IDENTITY", "服务返回未认证/无权限状态或登录页。", "核对测试身份、Cookie 和服务认证基址。");
        }
        if (!statuses.includes(response.status)) throw new PreflightError("HTTP_STATUS", `服务返回非预期 HTTP ${response.status}。`, "检查服务日志与目标页面，不要仅凭端口连通认定就绪。");
        let value = body;
        if (type === "json") {
          if (!/\bapplication\/(?:[\w.-]+\+)?json\b/i.test(contentType)) throw new PreflightError("RESPONSE_TYPE", "预期 JSON，实际响应类型不符。", "检查是否连接了错误服务、代理或登录页。");
          try { value = JSON.parse(body); } catch { throw new PreflightError("RESPONSE_TYPE", "响应不是有效 JSON。", "检查服务响应和代理配置。"); }
        } else if (type === "html" && (!/\btext\/html\b/i.test(contentType) || errorBody(body))) {
          throw new PreflightError("RESPONSE_TYPE", "预期正常 HTML 页面，实际类型不符或为错误页。", "检查服务编译日志和目标页面。");
        }
        if (validate && !validate(value)) throw new PreflightError("SERVICE_MISMATCH", "服务响应不满足本次测试契约。", "核对工作树、开发/生产模式、功能配置与测试身份；端口可用不代表服务适用。");
        return { status: response.status, contentType };
      }
    } catch (error) {
      const failure = classifyFailure(error);
      // Only explicitly starting services opt into a bounded readiness window.
      if (Date.now() >= deadline || !["CONNECTION_REFUSED", "CONNECTION_RESET", "NOT_READY", "HTTP_STATUS"].includes(failure.code)) throw failure;
      await delay(Math.min(100, Math.max(1, deadline - Date.now())));
      if (Date.now() >= deadline) throw failure;
      current = new URL(path, base);
    }
  }
}

// Run after the script's own fixtures/login setup. Inspect browser-visible state;
// do not make an unauthenticated server probe stand in for the browser session.
export async function checkPageReady(page, { readySelector, authenticated = false, timeoutMs = 5000 }) {
  try {
    const result = await page.waitForFunction(({ readySelector, authenticated }) => {
      if (document.querySelector('#__next_error__')) return "error";
      if (authenticated && (/\/(?:login|sign-in|signin)(?:\/|$)/i.test(location.pathname) || /社区登录未完成，请返回主站重试/.test(document.body?.innerText ?? ""))) return "identity";
      const element = document.querySelector(readySelector);
      return element && element.getClientRects().length > 0 ? "ready" : false;
    }, { readySelector, authenticated }, { timeout: timeoutMs });
    const state = await result.jsonValue();
    await result.dispose();
    if (state === "identity") throw new PreflightError("IDENTITY", "浏览器未处于所需测试身份或被送回登录页。", "检查模拟身份/登录准备是否完成及对应 API 路由是否生效。");
    if (state === "error") throw new PreflightError("RESPONSE_TYPE", "浏览器显示应用错误页。", "检查服务和编译日志。");
  } catch (error) { throw classifyFailure(error); }
}

export async function launchBrowser(browserType, options = { headless: true }) {
  try { return await browserType.launch(options); }
  catch (error) { throw classifyFailure(error); }
}
