import { readFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { MERGE_CALF_SCHEMA_QUERY } from "@/lib/merge-calf/schema";

const read = (path: string) => readFileSync(path, "utf8");

describe("排行榜发布边界", () => {
  it("健康检查和部署使用同一结构检查", () => {
    expect(MERGE_CALF_SCHEMA_QUERY).toBe(read("deploy/check-merge-calf-schema.sql"));
  });
  it("只开放精确成绩路径的POST，读取榜单禁用缓存", () => {
    const rules = read("deploy/nginx/merge-calf-locations.conf");
    const [write, board] = rules.split("    location = /api/v1/merge-calf/leaderboard {");
    expect(write).toContain("location = /api/v1/merge-calf/scores {");
    expect(write).toContain("limit_except POST { deny all; }");
    expect(board).toContain("limit_except GET { deny all; }");
    for (const block of [write, board]) {
      expect(block).toContain("proxy_cache off;");
      expect(block).toContain('Cache-Control "private, no-store"');
    }
    expect(read("deploy/nginx/niuren.conf.example")).toContain(rules);
  });
  it("游戏音乐和音效使用版本目录长缓存，页面本身仍重新验证", () => {
    const rules = read("deploy/nginx/merge-calf-locations.conf");
    const staticBlock = rules.slice(
      rules.indexOf("location ~ ^/games/merge-calf/(?:audio|music|heads)/"),
      rules.indexOf("location = /api/v1/merge-calf/scores"),
    );
    expect(staticBlock).not.toContain("location ~ ^/games/merge-calf/ {");
    expect(staticBlock).toContain("limit_except GET { deny all; }");
    expect(staticBlock).toContain('Cache-Control "public, max-age=2592000, immutable"');
    expect(staticBlock).not.toContain("always");
    expect(read("next.config.ts")).toContain('source: "/games/merge-calf/:folder(audio|music|heads)/:path+"');
  });
  it("发布探针和 Nginx 安装器使用配置的站点地址", () => {
    const deployment = read("scripts/deploy-remote.sh");
    expect(deployment).toContain('"$voice_release" "$site_url" <<\'REMOTE_SCRIPT\'');
    expect(deployment).toContain('site_url="$5"');
    expect(deployment).toContain('python3 deploy/nginx/install-merge-calf-locations.py "$remote_dir" "$short_sha" "$site_url"');
    expect(deployment).toContain('deploy/check-merge-calf-api.py "$site_url" "127.0.0.1"');
    expect(read("deploy/nginx/install-merge-calf-locations.py")).toContain("def active_site(base_url):");
  });
  it.each(["success", "blocked-post", "broken-board", "disabled"])("API probe detects %s through actual route contracts", async (scenario) => {
    const script = `
import json, runpy, subprocess, sys
scenario = sys.argv[1]
sys.argv = ['probe', 'https://niu123.net']
def output(command, **kwargs):
    post = '--request' in command
    if post:
        return '<html>Forbidden</html>\\n403' if scenario == 'blocked-post' else json.dumps({'error': '登录后才会上榜。'}) + '\\n401'
    return json.dumps({'enabled': scenario != 'disabled', 'entries': [], 'total': 0, **({'error': 'broken'} if scenario == 'broken-board' else {})}) + ('\\n503' if scenario == 'broken-board' else '\\n200')
subprocess.check_output = output
try:
    runpy.run_path('deploy/check-merge-calf-api.py', run_name='__main__')
    assert scenario in ['success', 'disabled']
except (SystemExit, ValueError):
    assert scenario in ['blocked-post', 'broken-board']
`;
    await promisify(execFile)("python3", ["-c", script, scenario]);
  });
});
