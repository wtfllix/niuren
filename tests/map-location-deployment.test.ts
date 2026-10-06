import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const nginx = readFileSync("deploy/nginx/niuren.conf.example", "utf8");
const deployment = readFileSync("scripts/deploy-remote.sh", "utf8");
const compose = readFileSync("compose.yaml", "utf8");
function endpointBlock(path: string) {
  const start = nginx.indexOf(`location = ${path} {`);
  expect(start, `Missing exact Nginx route for ${path}`).toBeGreaterThanOrEqual(0);
  return nginx.slice(start, nginx.indexOf("\n    }", start));
}

describe("map location release proxy configuration", () => {
  it("initializes and migrates coarse profile fields before switching Web, with a verified backup", () => {
    expect(compose).toContain("./deploy/postgres/031-profile-location.sql:/docker-entrypoint-initdb.d/031-profile-location.sql:ro");
    const migration = deployment.indexOf("< deploy/postgres/031-profile-location.sql");
    expect(migration).toBeGreaterThan(0);
    expect(migration).toBeLessThan(deployment.lastIndexOf("docker compose up -d web"));
    const block = deployment.slice(deployment.indexOf("profile_location_schema_query="), deployment.indexOf('\nsed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=sha-$short_sha/"'));
    expect(block).toContain("pre-031-profile-location-");
    expect(block).toContain("pg_dump -U niuren -d niuren --format=custom </dev/null");
    expect(block).toContain('pg_restore --list < "$migration_backup"');
    expect(block.indexOf("pg_restore --list")).toBeLessThan(block.indexOf("< deploy/postgres/031-profile-location.sql"));
    expect(block).toContain("COUNT(*)=3");
    expect(block).toContain("is_nullable='YES'");
    expect(block).toContain("timestamp with time zone");
    expect(block).toContain("auth_users_location_idx");
    expect(block).toContain("031 位置资料迁移校验失败");
  });
  it("allows profile GET and PUT through a dedicated route instead of the read-only page fallback", () => {
    const block = endpointBlock("/api/v1/profile/location");
    expect(block).toContain("limit_except GET PUT { deny all; }");
    expect(block).toContain("client_max_body_size 2k;");
    expect(block).toContain('Cache-Control "private, no-store" always;');
  });
  it("keeps stats read-only and disables proxy caches without overriding no-store with page headers", () => {
    const block = endpointBlock("/api/v1/map/stats");
    expect(block).toContain("limit_except GET { deny all; }");
    expect(block).toContain('Cache-Control "no-store" always;');
    expect(block).not.toContain("proxy_hide_header Cache-Control");
  });
  it.each(["/api/v1/profile/location", "/api/v1/map/stats"])("bypasses reading and writing proxy caches for %s", (path) => {
    const block = endpointBlock(path);
    expect(block).toContain("proxy_pass http://niuren_nextjs;");
    expect(block).toContain("proxy_cache off;");
    expect(block).toContain("proxy_cache_bypass 1;");
    expect(block).toContain("proxy_no_cache 1;");
  });
});
