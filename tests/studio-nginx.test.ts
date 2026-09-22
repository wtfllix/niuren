import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const nginx = readFileSync(new URL("../deploy/nginx/niuren.conf.example", import.meta.url), "utf8");

describe("studio SSE nginx contract", () => {
  it("uses a dedicated unbuffered long-lived location", () => {
    const location = nginx.match(/location = \/api\/v1\/danmu\/studio\/stream \{([\s\S]*?)\n    \}/)?.[1] ?? "";
    expect(location).toContain("proxy_buffering off;");
    expect(location).toContain("proxy_cache off;");
    expect(location).toContain("proxy_read_timeout 3600s;");
    expect(location).toContain("proxy_send_timeout 3600s;");
    expect(location).not.toContain("limit_req");
  });

  it("allows only POST on the dedicated Studio login endpoint", () => {
    const location = nginx.match(/location = \/api\/v1\/danmu\/studio\/login \{([\s\S]*?)\n    \}/)?.[1] ?? "";
    expect(location).toContain("client_max_body_size 1k;");
    expect(location).toContain("limit_except POST { deny all; }");
    expect(location).toContain('add_header Cache-Control "private, no-store" always;');
  });
});
