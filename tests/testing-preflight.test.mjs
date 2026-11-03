import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer } from "node:http";
import { checkHttp, checkPageReady, classifyFailure, launchBrowser, requireArgument,
  requireEnvironment, requirePaths, targetURL } from "../scripts/testing/preflight.mjs";

describe("testing preflight contracts", () => {
  it("checks required configuration without printing supplied secrets", () => {
    expect(() => requireEnvironment(["TEST_SECRET"], {})).toThrow(/ENV_MISSING.*TEST_SECRET/);
    expect(() => requireEnvironment(["TEST_SECRET"], { TEST_SECRET: "   " })).toThrow(/ENV_MISSING/);
    expect(() => requireEnvironment(["TEST_SECRET"], { TEST_SECRET: "private-value" })).not.toThrow();
    expect(() => requireArgument(undefined, { name: "socket" })).toThrow(/ARGUMENT.*socket/);
    expect(() => requireArgument("unsafe", { name: "socket", validate: s => s.startsWith("/tmp/") })).toThrow(/ARGUMENT/);
    expect(requireArgument("/tmp/test.sock", { name: "socket" })).toBe("/tmp/test.sock");
  });

  it.each(["https://user:private-value@localhost", "http://localhost/?token=private-value", "not a URL", "https://example.com", "http://localhost:99999"])("rejects unsuitable target %s without echoing it", input => {
    try { targetURL(input); throw new Error("expected failure"); }
    catch (error) { expect(error.code).toBe("TARGET"); expect(error.message).not.toContain("private-value"); }
  });

  it.each([
    ["EPERM private-value", "PERMISSION"], ["sandbox_host Operation not permitted", "PERMISSION"],
    ["EADDRINUSE", "PORT_IN_USE"], ["ERR_CONNECTION_REFUSED", "CONNECTION_REFUSED"],
    ["ECONNRESET", "CONNECTION_RESET"], ["ENOTFOUND", "DNS"],
    ["Executable doesn't exist", "BROWSER_MISSING"], ["Timeout 30000ms exceeded", "NOT_READY"],
  ])("classifies %s without exposing the raw error", (message, code) => {
    const failure = classifyFailure(new Error(message));
    expect(failure.code).toBe(code); expect(failure.message).not.toContain("private-value");
  });

  it("recognizes nested fetch errors and keeps browser launch options unchanged", async () => {
    expect(classifyFailure(new Error("fetch failed", { cause: Object.assign(new Error(), { code: "ECONNREFUSED" }) })).code).toBe("CONNECTION_REFUSED");
    expect(classifyFailure(new AggregateError([Object.assign(new Error(), { code: "ECONNREFUSED" })])).code).toBe("CONNECTION_REFUSED");
    const options = { headless: true };
    await expect(launchBrowser({ launch: async received => { expect(received).toBe(options); throw new Error("Operation not permitted private-value"); } }, options)).rejects.toMatchObject({ code: "PERMISSION" });
  });

  it("reports missing generated dependencies before attempting imports", async () => {
    await expect(requirePaths([{ path: new URL("../scripts/testing/preflight.mjs", import.meta.url), label: "公共模块", next: "检查路径" }])).resolves.toBeUndefined();
    await expect(requirePaths([{ path: "/tmp/niuren-preflight-nonexistent/dependency", label: "测试依赖", next: "准备源码" }])).rejects.toMatchObject({ code: "DEPENDENCY" });
  });

  it("does not mistake an expected anonymous login page for an identity failure", async () => {
    const fetchImpl = async () => new Response('<form id="login">邮箱登录</form>', { headers: { "content-type": "text/html" } });
    await expect(checkHttp({ baseURL: "http://localhost:3000", path: "/login", allowLogin: true, validate: html => html.includes("<form"), fetchImpl })).resolves.toMatchObject({ status: 200 });
  });

  it("never retries configuration, identity or permission errors during readiness polling", async () => {
    let requests = 0;
    const fetchImpl = async () => { requests++; throw Object.assign(new Error("private-value"), { code: "EPERM" }); };
    await expect(checkHttp({ baseURL: "http://localhost:3000", readyTimeoutMs: 1000, fetchImpl })).rejects.toMatchObject({ code: "PERMISSION" });
    expect(requests).toBe(1);
  });

  it("checks browser readiness after fixture setup and diagnoses identity failure", async () => {
    for (const state of ["ready", "identity", "error"]) {
      const page = { waitForFunction: async (_fn, args) => {
        expect(args.authenticated).toBe(true);
        return { jsonValue: async () => state, dispose: async () => {} };
      } };
      const result = checkPageReady(page, { readySelector: ".fixture", authenticated: true });
      if (state === "ready") await expect(result).resolves.toBeUndefined();
      else await expect(result).rejects.toMatchObject({ code: state === "identity" ? "IDENTITY" : "RESPONSE_TYPE" });
    }
  });
});

describe("preflight against a disposable HTTP service", () => {
  let server, baseURL, coldRequests = 0;
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === "/redirect") { res.writeHead(302, { location: "/login" }); return res.end(); }
      if (req.url === "/external") { res.writeHead(302, { location: "https://example.com/login" }); return res.end(); }
      if (req.url === "/cold" && ++coldRequests < 2) { res.writeHead(503); return res.end(); }
      if (req.url === "/unauthorized") { res.writeHead(401, { "content-type": "application/json" }); return res.end('{"user":null}'); }
      if (req.url === "/error") { res.writeHead(200, { "content-type": "text/html" }); return res.end('<html id="__next_error__"></html>'); }
      if (req.url === "/login") { res.writeHead(200, { "content-type": "text/html" }); return res.end('<form id="login">登录</form>'); }
      if (req.url === "/identity") { res.writeHead(200, { "content-type": "text/html" }); return res.end("社区登录未完成，请返回主站重试。"); }
      if (req.url === "/wrong") { res.writeHead(200, { "content-type": "text/html" }); return res.end("Other application"); }
      if (req.url === "/invalid-json") { res.writeHead(200, { "content-type": "application/json" }); return res.end("not JSON"); }
      if (req.url === "/not-ready") { res.writeHead(503); return res.end(); }
      if (req.url === "/slow-body") { res.writeHead(200, { "content-type": "application/json" }); res.flushHeaders(); return; }
      res.writeHead(200, { "content-type": "application/json" }); res.end('{"service":"isolated-test","ready":true}');
    });
    await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
    baseURL = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(async () => { server?.closeAllConnections(); if (server?.listening) await new Promise(resolve => server.close(resolve)); });

  it("accepts a dynamically allocated isolated service with the right contract", async () => {
    await expect(checkHttp({ baseURL, type: "json", validate: data => data.service === "isolated-test" && data.ready })).resolves.toMatchObject({ status: 200 });
  });
  it.each([
    ["/wrong", "json", "RESPONSE_TYPE"], ["/error", "html", "RESPONSE_TYPE"],
    ["/invalid-json", "json", "RESPONSE_TYPE"], ["/unauthorized", "json", "IDENTITY"],
    ["/identity", "html", "IDENTITY"], ["/external", "html", "REDIRECT"],
  ])("fails quickly on %s", async (path, type, code) => {
    await expect(checkHttp({ baseURL, path, type })).rejects.toMatchObject({ code });
  });
  it("rejects a reachable service with the wrong application contract", async () => {
    await expect(checkHttp({ baseURL, type: "json", validate: data => data.service === "different-service" })).rejects.toMatchObject({ code: "SERVICE_MISMATCH" });
  });
  it("allows a declared login redirect but rejects it for authenticated probes", async () => {
    await expect(checkHttp({ baseURL, path: "/redirect", allowRedirects: true })).rejects.toMatchObject({ code: "IDENTITY" });
    await expect(checkHttp({ baseURL, path: "/redirect", allowRedirects: true, allowLogin: true, validate: html => html.includes('<form id="login">') })).resolves.toMatchObject({ status: 200 });
  });
  it("can explicitly verify an expected anonymous 401", async () => {
    await expect(checkHttp({ baseURL, path: "/unauthorized", type: "json", allowLogin: true, statuses: [401], validate: data => data.user === null })).resolves.toMatchObject({ status: 401 });
  });
  it("waits only within an explicit readiness budget for an owned service", async () => {
    await expect(checkHttp({ baseURL, path: "/cold", type: "json", readyTimeoutMs: 1000 })).resolves.toMatchObject({ status: 200 });
    expect(coldRequests).toBe(2);
  });
  it("fails when the readiness budget expires and when a response body stalls", async () => {
    await expect(checkHttp({ baseURL, path: "/not-ready", readyTimeoutMs: 150, timeoutMs: 100 })).rejects.toMatchObject({ code: "HTTP_STATUS" });
    await expect(checkHttp({ baseURL, path: "/slow-body", type: "json", timeoutMs: 100 })).rejects.toMatchObject({ code: "NOT_READY" });
  });
  it("reports an unavailable port without waiting for browser timeouts", async () => {
    const temporary = createServer();
    await new Promise(resolve => temporary.listen(0, "127.0.0.1", resolve));
    const unusedURL = `http://127.0.0.1:${temporary.address().port}`;
    await new Promise(resolve => temporary.close(resolve));
    // Some execution environments reset a closed-port connection instead of
    // returning ECONNREFUSED. Both must remain explicit connectivity failures.
    try { await checkHttp({ baseURL: unusedURL, timeoutMs: 500 }); throw new Error("expected unavailable service"); }
    catch (error) { expect(["CONNECTION_REFUSED", "CONNECTION_RESET"]).toContain(error.code); }
  });
});
