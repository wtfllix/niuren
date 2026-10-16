import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { spawn, spawnSync, execFile } from "node:child_process";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";

const config = readFileSync("deploy/nginx/niuren.conf.example", "utf8");
const locations = [...config.matchAll(/^\s*location\s+(?:(=|\^~|~|~\*)\s+)?("[^"]+"|\S+)\s*\{/gm)].map((match) => {
  const next = config.indexOf("\n    location ", match.index! + match[0].length);
  return { modifier: match[1] ?? "", pattern: match[2].replace(/^"|"$/g, ""),
    block: config.slice(match.index, next === -1 ? config.length : next) };
});
function matched(path: string) {
  return locations.find((location) => location.modifier === "=" && location.pattern === path)
    ?? locations.find((location) => location.modifier === "~" && new RegExp(location.pattern).test(path))
    ?? locations.filter((location) => location.modifier === "" && path.startsWith(location.pattern))
      .sort((a, b) => b.pattern.length - a.pattern.length)[0];
}

describe("companion production method and cache boundaries", () => {
  const id = "12345678-1234-4234-8234-123456789012";
  it.each([
    ["/api/v1/companion/stats", "GET"], ["/api/v1/companion/sessions", "POST"],
    ["/api/v1/companion/store", "GET"], ["/api/v1/companion/store/purchase", "POST"], ["/api/v1/companion/store/equip", "POST"],
    [`/api/v1/companion/sessions/${id}/heartbeat`, "POST"], [`/api/v1/companion/sessions/${id}/end`, "POST"],
  ])("allows only %s's intended %s method and disables all proxy caching", (path, method) => {
    const block = matched(path)!.block;
    expect(block).toContain(`limit_except ${method} { deny all; }`);
    expect(block).toContain("proxy_cache off;");
    expect(block).toContain("proxy_no_cache 1;");
    expect(block).toContain("proxy_hide_header Cache-Control;");
    expect(block).toContain('add_header Cache-Control "private, no-store" always;');
    expect(block).toContain("proxy_set_header X-Real-IP $remote_addr;");
    expect(block).not.toContain("s-maxage");
    if (method === "POST") expect(block).toContain("client_max_body_size 1k;");
  });
  it.each([
    "/api/v1/companion/anything", "/api/v1/companion/sessions/bad/heartbeat",
    `/api/v1/companion/sessions/${id}/spend`, `/api/v1/companion/sessions/${id}/end/extra`,
    "/api/v1/companion/sessions/", "/api/other-write",
  ])("does not open POST on %s", (path) => {
    expect(matched(path)!.block).toContain("limit_except GET HEAD { deny all; }");
  });
  it("initializes and backs up/migrates 035 before switching Web", () => {
    const compose = readFileSync("compose.yaml", "utf8");
    const deploy = readFileSync("scripts/deploy-remote.sh", "utf8");
    expect(compose).toContain("./deploy/postgres/035-companion.sql:/docker-entrypoint-initdb.d/035-companion.sql:ro");
    expect(compose).toContain("./deploy/postgres/036-companion-live-sessions.sql:/docker-entrypoint-initdb.d/036-companion-live-sessions.sql:ro");
    expect(compose).toContain("./deploy/postgres/037-companion-store.sql:/docker-entrypoint-initdb.d/037-companion-store.sql:ro");
    expect(compose).toContain("./deploy/postgres/038-interaction-rewards.sql:/docker-entrypoint-initdb.d/038-interaction-rewards.sql:ro");
    expect(deploy).toContain("pre-038-interaction-rewards-");
    expect(deploy.indexOf("< deploy/postgres/038-interaction-rewards.sql")).toBeLessThan(deploy.lastIndexOf("docker compose up -d web"));
    expect(compose).toContain("./deploy/postgres/039-note-rewards.sql:/docker-entrypoint-initdb.d/039-note-rewards.sql:ro");
    expect(deploy).toContain("pre-039-note-rewards-");
    expect(deploy.indexOf("< deploy/postgres/039-note-rewards.sql")).toBeLessThan(deploy.lastIndexOf("docker compose up -d web"));
    expect(compose).toContain("companion-store-data:/app/companion-data");
    expect(deploy).toContain("pre-037-companion-store-");
    expect(deploy.indexOf("< deploy/postgres/037-companion-store.sql")).toBeLessThan(deploy.lastIndexOf("docker compose up -d web"));
    expect(deploy).toContain("pre-036-companion-live-");
    expect(deploy.indexOf("< deploy/postgres/036-companion-live-sessions.sql")).toBeLessThan(deploy.lastIndexOf("docker compose up -d web"));
    expect(deploy).toContain("pre-035-companion-");
    expect(deploy.indexOf("< deploy/postgres/035-companion.sql")).toBeLessThan(deploy.lastIndexOf("docker compose up -d web"));
    const migration = readFileSync("deploy/postgres/035-companion.sql", "utf8");
    expect(migration).toContain("UNIQUE (user_id, source, reference_id)");
    expect(migration).not.toContain("UNIQUE (user_id, source, reference_id, rule_version)");
  });
});

it("allows only authenticated notification reads/acknowledgements through the proxy", () => {
  const block = matched("/api/account/point-notifications")!.block;
  expect(block).toContain("limit_except GET POST { deny all; }");
  expect(block).toContain("client_max_body_size 1k;");
  expect(block).toContain("proxy_cache off;");
  expect(block).toContain('add_header Cache-Control "private, no-store" always;');
});

it.skipIf(Boolean(spawnSync("nginx", ["-v"]).error))("real nginx validates config, methods, body limits and private response headers", async () => {
  const directory = await mkdtemp(join(tmpdir(), "niuren-companion-nginx-"));
  const upstream = createServer((_request, response) => {
    response.setHeader("Cache-Control", "public, s-maxage=999");
    response.setHeader("Content-Type", "application/json");
    response.end('{"ok":true}');
  });
  const reservation = createServer();
  let nginx: ReturnType<typeof spawn> | undefined;
  try {
    await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
    await new Promise<void>((resolve) => reservation.listen(0, "127.0.0.1", resolve));
    const upstreamPort = (upstream.address() as { port: number }).port;
    const proxyPort = (reservation.address() as { port: number }).port;
    await new Promise<void>((resolve) => reservation.close(() => resolve()));
    const file = join(directory, "nginx.conf");
    const blocks = locations.filter((location) => location.pattern.startsWith("/api/v1/companion")
      || location.pattern.startsWith("^/api/v1/companion")).map((location) => location.block).join("\n");
    await writeFile(file, `worker_processes 1; master_process off; daemon off;
      error_log ${directory}/error.log; pid ${directory}/nginx.pid;
      events { worker_connections 128; }
      http { access_log off; client_body_temp_path ${directory}/body; proxy_temp_path ${directory}/proxy;
        upstream niuren_nextjs { server 127.0.0.1:${upstreamPort}; }
        server { listen 127.0.0.1:${proxyPort}; ${blocks}
          location / { limit_except GET HEAD { deny all; } proxy_pass http://niuren_nextjs; }
        }
      }`);
    await promisify(execFile)("nginx", ["-t", "-p", directory, "-c", file]);
    nginx = spawn("nginx", ["-p", directory, "-c", file], { stdio: "ignore" });
    const endpoint = `http://127.0.0.1:${proxyPort}`;
    let ready = false;
    for (let attempt = 0; attempt < 100 && !ready; attempt++) {
      try { ready = (await fetch(`${endpoint}/api/v1/companion/stats`)).ok; }
      catch { await new Promise((resolve) => setTimeout(resolve, 10)); }
    }
    expect(ready).toBe(true);
    const id = "12345678-1234-4234-8234-123456789012";
    for (const [path, method] of [["stats", "GET"], ["sessions", "POST"], ["store", "GET"], ["store/purchase", "POST"], ["store/equip", "POST"],
      [`sessions/${id}/heartbeat`, "POST"], [`sessions/${id}/end`, "POST"]]) {
      const allowed = await fetch(`${endpoint}/api/v1/companion/${path}`, { method, ...(method === "POST" ? { body: "{}" } : {}) });
      expect(allowed.status).toBe(200);
      expect(allowed.headers.get("cache-control")).toBe("private, no-store");
      const denied = await fetch(`${endpoint}/api/v1/companion/${path}`, { method: method === "GET" ? "POST" : "GET" });
      expect(denied.status).toBe(403);
      expect(denied.headers.get("cache-control")).toBe("private, no-store");
    }
    expect((await fetch(`${endpoint}/api/v1/companion/sessions`, { method: "POST", body: "x".repeat(1025) })).status).toBe(413);
    expect((await fetch(`${endpoint}/api/v1/companion/sessions/${id}/spend`, { method: "POST" })).status).toBe(403);
    expect((await fetch(`${endpoint}/api/v1/companion/sessions/not-a-uuid/heartbeat`, { method: "POST" })).status).toBe(403);
  } finally {
    if (nginx && nginx.exitCode === null && nginx.signalCode === null) {
      const stopped = new Promise((resolve) => nginx!.once("exit", resolve));
      nginx.kill("SIGTERM");
      await stopped;
    }
    upstream.closeAllConnections();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  }
}, 10_000);
