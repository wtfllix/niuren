import { expect, it } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

it.each(["companion-store", "announcement-image", "merge-calf"].flatMap((feature) => ["existing", "inline-template", "nginx-failure", "repeat"].map((scenario) => ({ feature, scenario }))))("$feature Nginx installer preserves site config and handles $scenario safely", async ({ feature, scenario }) => {
  const directory = await mkdtemp(join(tmpdir(), `${feature}-nginx-install-`));
  try {
    const rules = await readFile(`deploy/nginx/${feature}-locations.conf`, "utf8");
    const site = `server {\n    server_name niu123.net;\n    ssl_certificate /keep/my/cert.pem;\n${scenario === "inline-template" ? rules : ""}\n    location / { proxy_pass http://127.0.0.1:3000; }\n}\n`;
    await mkdir(join(directory, "deploy/nginx"), { recursive: true });
    await writeFile(join(directory, `deploy/nginx/${feature}-locations.conf`), rules);
    await writeFile(join(directory, ".env"), "WEB_PORT=3080\n");
    await writeFile(join(directory, "site.conf"), site);
    const code = `
import importlib.util, pathlib, subprocess, sys
spec = importlib.util.spec_from_file_location("installer", "deploy/nginx/install-${feature}-locations.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
root = pathlib.Path(sys.argv[1])
scenario = sys.argv[2]
site = root / "site.conf"
original = site.read_text()
module.active_site = (lambda base_url: (site, original.index("{"), len(original))) if "${feature}" == "merge-calf" else (lambda: (site, original.index("{"), len(original)))
module.Path = lambda value: (root / "snippets/${feature}.conf") if str(value).startswith("/etc/nginx/snippets/") else pathlib.Path(value)
def run(command, **kwargs):
    if scenario == "nginx-failure" and kwargs.get("check"):
        raise subprocess.CalledProcessError(1, command)
    return subprocess.CompletedProcess(command, 0)
module.subprocess.run = run
sys.argv = ["installer", str(root), "abcdef0"]
try:
    module.main()
    assert scenario != "nginx-failure"
    if scenario == "repeat":
        first = site.read_text()
        module.active_site = (lambda base_url: (site, first.index("{"), len(first))) if "${feature}" == "merge-calf" else (lambda: (site, first.index("{"), len(first)))
        sys.argv = ["installer", str(root), "abcdef1"]
        module.main()
        assert site.read_text() == first
except subprocess.CalledProcessError:
    assert scenario == "nginx-failure"
    assert site.read_text() == original
`;
    await promisify(execFile)("python3", ["-c", code, directory, scenario], { env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
    const updated = await readFile(join(directory, "site.conf"), "utf8");
    expect(updated).toContain("ssl_certificate /keep/my/cert.pem");
    expect(await readFile(join(directory, `runtime/${feature}-release/nginx-before-abcdef0/site.conf`), "utf8")).toBe(site);
    if (scenario === "nginx-failure") expect(updated).toBe(site);
    else {
      expect(updated.split(`include /etc/nginx/snippets/niuren-${feature}.conf;`)).toHaveLength(2);
      expect(updated).not.toContain(feature === "companion-store" ? "location = /api/v1/companion/store" : feature === "merge-calf" ? "location = /api/v1/merge-calf/scores" : "location = /api/manage/announcements/images");
      expect(await readFile(join(directory, `snippets/${feature}.conf`), "utf8")).toContain("http://127.0.0.1:3080");
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
});
