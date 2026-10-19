import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const config = readFileSync("deploy/nginx/niuren.conf.example", "utf8");
const deploymentScript = readFileSync("scripts/deploy-remote.sh", "utf8");
const compose = readFileSync("compose.yaml", "utf8");

function locationBlock(marker: string): string {
  const start = config.indexOf(marker);
  expect(start).toBeGreaterThanOrEqual(0);
  const nextLocation = config.indexOf("\n    location ", start + marker.length);
  return config.slice(start, nextLocation === -1 ? config.length : nextLocation);
}

function matchedLocation(path: string) {
  const locations = [...config.matchAll(/^\s*location\s+(?:(=|\^~|~|~\*)\s+)?("[^"]+"|\S+)\s*\{/gm)]
    .map((match) => ({
      modifier: match[1] ?? "",
      pattern: match[2].replace(/^"|"$/g, ""),
      marker: match[0].trim(),
    }));
  const exact = locations.find((location) => location.modifier === "=" && location.pattern === path);
  if (exact) return exact;
  const prefix = locations
    .filter((location) => (location.modifier === "" || location.modifier === "^~") && path.startsWith(location.pattern))
    .sort((a, b) => b.pattern.length - a.pattern.length)[0];
  if (prefix?.modifier === "^~") return prefix;
  return locations.find((location) => (location.modifier === "~" || location.modifier === "~*")
    && new RegExp(location.pattern, location.modifier === "~*" ? "i" : "").test(path)) ?? prefix;
}

describe("production Nginx cache boundaries", () => {
  it("uses the configured VPS SSH port for SSH and rsync deployment operations", () => {
    expect(deploymentScript).toContain('deploy_port="${NIUREN_SSH_PORT:-}"');
    expect(deploymentScript).toContain("sed -n '2p'");
    expect(deploymentScript).toContain('-p "$deploy_port"');
    expect(deploymentScript).toContain('-e "$rsync_ssh"');
  });

  it("initializes new databases and migrates existing databases before starting the new Web image", () => {
    expect(compose).toContain("./deploy/postgres/029-announcements.sql:/docker-entrypoint-initdb.d/029-announcements.sql:ro");
    expect(compose).toContain("./deploy/postgres/040-announcement-upload-images.sql:/docker-entrypoint-initdb.d/040-announcement-upload-images.sql:ro");
    expect(deploymentScript).toContain("pre-040-announcement-upload-images-");
    expect(deploymentScript.indexOf("< deploy/postgres/040-announcement-upload-images.sql")).toBeLessThan(deploymentScript.lastIndexOf("docker compose up -d web"));
    expect(compose).toContain("./deploy/postgres/026-account-live-checkin.sql:/docker-entrypoint-initdb.d/026-account-live-checkin.sql:ro");
    expect(deploymentScript).toContain("pre-026-account-live-checkin-");
    expect(deploymentScript).toContain("< deploy/postgres/026-account-live-checkin.sql");
    expect(deploymentScript.indexOf("< deploy/postgres/026-account-live-checkin.sql")).toBeLessThan(deploymentScript.lastIndexOf("docker compose up -d web"));
    expect(compose).toContain("./deploy/postgres/027-champions-shanghai-groups.sql:/docker-entrypoint-initdb.d/027-champions-shanghai-groups.sql:ro");
    expect(compose).toContain("./deploy/postgres/028-champions-shanghai-playoffs.sql:/docker-entrypoint-initdb.d/028-champions-shanghai-playoffs.sql:ro");
    expect(deploymentScript).toContain("pre-028-champions-shanghai-playoffs-");
    expect(deploymentScript).toContain("< deploy/postgres/028-champions-shanghai-playoffs.sql");
    expect(deploymentScript.indexOf("< deploy/postgres/028-champions-shanghai-playoffs.sql")).toBeLessThan(deploymentScript.lastIndexOf("docker compose up -d web"));
  });

  it("serves retained Next.js assets without caching missing files", () => {
    const block = locationBlock("location /_next/static/");

    expect(block).toContain("root /opt/niuren/runtime/next-static/current;");
    expect(block).toContain("try_files $uri =404;");
    expect(block).toContain('add_header Cache-Control "public, max-age=31536000, immutable";');
    expect(block).not.toContain("immutable\" always");
    expect(block).not.toContain("proxy_pass");
  });

  it("requires page documents to revalidate across deployments", () => {
    const block = locationBlock("location / {");

    expect(block).toContain('Cache-Control "private, no-cache, must-revalidate" always');
    expect(block).not.toContain("stale-while-revalidate");
  });

  it("caches same-origin video fallbacks as immutable media", () => {
    const block = locationBlock("location /videos/");

    expect(block).toContain("proxy_pass http://niuren_nextjs;");
    expect(block).toContain('Cache-Control "public, max-age=2592000, immutable" always');
  });

  it("keeps the event ratings collection API private and uncached", () => {
    const block = locationBlock("location = /api/v1/event-ratings");

    expect(block).toContain("limit_except GET");
    expect(block).toContain("proxy_no_cache 1;");
    expect(block).toContain('Cache-Control "private, no-store" always');
  });

  it("retains the existing event detail API protections", () => {
    const ratingBlock = locationBlock("location ~ ^/api/v1/events/[A-Za-z0-9_-]+/rating$");
    const commentsBlock = locationBlock("location ~ ^/api/v1/events/[A-Za-z0-9_-]+/comments$");

    expect(ratingBlock).toContain("limit_except GET PUT");
    expect(ratingBlock).toContain('Cache-Control "private, no-store" always');
    expect(commentsBlock).toContain("limit_except GET POST");
    expect(commentsBlock).toContain('Cache-Control "private, no-store" always');
  });

  it("allows public danmu hot reactions without opening other write methods", () => {
    const block = locationBlock('location ~ "^/api/v1/danmu/hot/[a-f0-9]{64}/reaction$"');

    expect(block).toContain("client_max_body_size 1k;");
    expect(block).toContain("limit_except PUT");
    expect(block).toContain("proxy_pass http://niuren_nextjs;");
    expect(block).toContain('Cache-Control "private, no-store" always');
  });

  it("allows authenticated danmu hot management methods without opening other management APIs", () => {
    const pageBlock = locationBlock("location = /manage/danmu-hot");
    const apiBlock = locationBlock("location = /api/manage/danmu-hot");

    expect(pageBlock).toContain("limit_except GET HEAD");
    expect(apiBlock).toContain("limit_except GET POST PATCH");
    expect(apiBlock).toContain('Cache-Control "private, no-store" always');
  });

  it("allows only the account methods used by the public login flow", () => {
    const authBlock = locationBlock("location ^~ /api/auth/");
    const accountBlock = locationBlock("location = /api/account");

    expect(authBlock).toContain("client_max_body_size 2k;");
    expect(authBlock).toContain("limit_except POST");
    expect(authBlock).toContain('Cache-Control "private, no-store" always');
    expect(accountBlock).toContain("limit_except GET POST");
    expect(accountBlock).toContain('Cache-Control "private, no-store" always');
  });

  it("routes the new account and Shanghai APIs to Next.js with their required methods", () => {
    const routes = [
      ["/api/account/check-in", "GET POST", "2k"],
      ["/api/account/check-in/live", "POST", "2k"],
      ["/api/account/live-checkin-token", "GET POST DELETE", "2k"],
      ["/api/account/avatar", "POST", "6m"],
      [`/api/account/avatar/${"a".repeat(32)}`, "GET", null],
      ["/api/v1/tournaments/shanghai-2026", "GET", null],
      ["/api/v1/tournaments/shanghai-2026/playoffs", "GET", null],
      ["/api/v1/tournaments/shanghai-2026/playoffs/share-poster", "GET", null],
      ["/api/v1/tournaments/shanghai-2026/predictions/playoffs", "PUT", "4k"],
      ["/api/announcements/current", "GET", null],
      ["/api/announcements/00000000-0000-0000-0000-000000000000/acknowledge", "POST", "1k"],
      ["/manage/announcements", "GET HEAD", null],
      ["/api/manage/announcements", "GET POST", "16k"],
      ["/api/manage/announcements/images", "POST", "6m"],
      ["/api/v1/tournaments/shanghai-2026/predictions", "POST", "2k"],
      ["/api/v1/tournaments/shanghai-2026/predictions/groups/champions-shanghai-2026-a", "PUT", "2k"],
      ["/api/v1/tournaments/shanghai-2026/predictions/quarterfinal", "PUT", "2k"],
      ["/api/v1/tournaments/shanghai-2026/predictions/semifinal", "PUT", "2k"],
      ["/api/v1/tournaments/shanghai-2026/predictions/final", "PUT", "2k"],
      ["/api/v1/tournaments/shanghai-2026/predictions/me", "GET", null],
      ["/api/v1/tournaments/shanghai-2026/score/me", "GET", null],
      ["/manage/shanghai-2026", "GET HEAD", null],
      ["/api/manage/tournaments/shanghai-2026", "GET POST", "64k"],
    ] as const;

    for (const [path, methods, bodyLimit] of routes) {
      const location = matchedLocation(path);
      expect(location, path).toBeDefined();
      expect(location?.pattern, path).not.toBe("/");
      const block = locationBlock(location!.marker);
      expect(block, path).toContain(`limit_except ${methods} { deny all; }`);
      expect(block, path).toContain("proxy_pass http://niuren_nextjs;");
      if (bodyLimit) expect(block, path).toContain(`client_max_body_size ${bodyLimit};`);
      if (!path.startsWith("/api/account/avatar/") || path === "/api/account/avatar") {
        expect(block, path).toContain('Cache-Control "private, no-store" always');
      } else {
        expect(block, path).not.toContain("add_header Cache-Control");
      }
    }
  });

  it("does not route unsupported Shanghai writes through a permissive location", () => {
    const blocked = [
      "/api/v1/tournaments/shanghai-2026/predictions/me",
      "/api/v1/tournaments/shanghai-2026/score/me",
      "/api/v1/tournaments/shanghai-2026/predictions/unknown-stage",
      "/api/v1/tournaments/shanghai-2026/predictions/playoffs/unknown",
      "/api/announcements/not-a-uuid/acknowledge",
      `/api/account/avatar/${"g".repeat(32)}`,
    ];
    for (const path of blocked) {
      const location = matchedLocation(path);
      expect(location, path).toBeDefined();
      const block = locationBlock(location!.marker);
      expect(block, path).toContain("limit_except GET");
    }
  });

  it("preserves the application cache policy for public playoff statistics", () => {
    const block = locationBlock("location = /api/v1/tournaments/shanghai-2026/playoffs/stats");
    expect(block).toContain("limit_except GET { deny all; }");
    expect(block).toContain("proxy_pass http://niuren_nextjs;");
    expect(block).not.toContain("proxy_hide_header Cache-Control");
    expect(block).not.toContain("add_header Cache-Control");
  });

  it("opens only the required user management methods", () => {
    const pageBlock = locationBlock("location = /manage/users");
    const apiBlock = locationBlock("location = /api/manage/users");

    expect(pageBlock).toContain("limit_except GET HEAD");
    expect(apiBlock).toContain("client_max_body_size 2k;");
    expect(apiBlock).toContain("limit_except GET POST");
  });

  it("builds the static directory from both adjacent releases", () => {
    expect(deploymentScript).toContain('copy_next_static "$previous_image_ref"');
    expect(deploymentScript).toContain('copy_next_static "$expected_image_ref"');
    expect(deploymentScript).toContain('mv -Tf "$static_root/.current-$short_sha" "$static_root/current"');
  });

  it("serializes remote releases and never deletes a newer current static directory", () => {
    expect(deploymentScript).toContain("exec 9>runtime/deploy.lock");
    expect(deploymentScript).toContain("flock -n 9");
    expect(deploymentScript).toContain('current_static_target="$(readlink -f "$static_root/current")"');
    expect(deploymentScript).toContain('! -name "$current_static_release"');
    expect(deploymentScript).not.toContain('! -name "$static_release"');
  });

  it("does not let Docker database checks consume the SSH deployment script", () => {
    const databaseChecks = deploymentScript
      .split("\n")
      .filter(
        (line) =>
          line.includes("docker compose exec -T db") &&
          (line.includes(" -c \"") || line.includes(" pg_dump ")),
      );

    expect(databaseChecks.length).toBeGreaterThan(0);
    expect(databaseChecks.every((line) => line.includes("</dev/null"))).toBe(true);
    expect(deploymentScript).toContain("trap - EXIT\n  if (( status != 0 )); then rollback; fi\n  exit \"$status\"");
  });
});
