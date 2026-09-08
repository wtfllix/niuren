import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const config = readFileSync("deploy/nginx/niuren.conf.example", "utf8");
const deploymentScript = readFileSync("scripts/deploy-remote.sh", "utf8");

function locationBlock(marker: string): string {
  const start = config.indexOf(marker);
  expect(start).toBeGreaterThanOrEqual(0);
  const nextLocation = config.indexOf("\n    location ", start + marker.length);
  return config.slice(start, nextLocation === -1 ? config.length : nextLocation);
}

describe("production Nginx cache boundaries", () => {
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
