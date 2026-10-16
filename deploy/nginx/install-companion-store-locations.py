#!/usr/bin/env python3
"""Install just the companion store proxy rules, preserving the existing site config."""
import os
import re
import subprocess
import sys
from pathlib import Path

def server_blocks(text):
    for match in re.finditer(r"(?m)^\s*server\s*\{", text):
        start = text.index("{", match.start())
        depth, quote, escaped, comment = 0, None, False, False
        for index in range(start, len(text)):
            char = text[index]
            if comment:
                if char == "\n": comment = False
                continue
            if escaped:
                escaped = False
                continue
            if char == "\\":
                escaped = True
                continue
            if quote:
                if char == quote: quote = None
                continue
            if char in ["'", '"']:
                quote = char
            elif char == "#":
                comment = True
            elif char == "{":
                depth += 1
            elif char == "}":
                depth -= 1
                if depth == 0:
                    yield start, index + 1, text[start:index + 1]
                    break


def active_site():
    config = subprocess.run(["nginx", "-T"], check=True, capture_output=True, text=True).stdout
    parts = re.split(r"(?m)^# configuration file (.+):\n", config)
    candidates = []
    for index in range(1, len(parts), 2):
        path, text = parts[index], parts[index + 1]
        for start, end, block in server_blocks(text):
            names = re.findall(r"(?m)^\s*server_name\s+([^;]+);", block)
            if not any(set(namestr.split()) & {"niu123.net", "www.niu123.net"} for namestr in names):
                continue
            if "proxy_pass" in block:
                candidates.append((Path(path).resolve(), start, end))
    if len(candidates) != 1 or not str(candidates[0][0]).startswith("/etc/nginx/"):
        raise ValueError("Active website proxy requires operator review")
    return candidates[0]


def main():
    root, sha = Path(sys.argv[1]), sys.argv[2]
    if not re.fullmatch(r"[a-f0-9]{7}", sha):
        raise ValueError("Invalid release identifier")
    site, start, end = active_site()
    snippet = Path("/etc/nginx/snippets/niuren-companion-store.conf")
    directive = "    include /etc/nginx/snippets/niuren-companion-store.conf;\n\n"
    original = site.read_bytes()
    old_snippet = snippet.read_bytes() if snippet.exists() else None
    updated = original.decode()
    rules = (root / "deploy/nginx/companion-store-locations.conf").read_text()
    # Fresh installs may already contain the exact inline rules from the template.
    # Replace those with the include instead of creating duplicate locations.
    legacy_rules = rules.split("\n    location = /api/account/point-notifications", 1)[0].rstrip() + "\n"
    if rules in updated:
        updated = updated.replace(rules, directive, 1)
    elif legacy_rules in updated:
        # Upgrade an older fresh-install template without duplicating its routes.
        updated = updated.replace(legacy_rules, directive, 1)
        notice_rules = rules[rules.index("    location = /api/account/point-notifications"):]
        updated = updated.replace(notice_rules, "", 1)
    elif re.search(r"location\s+=\s+/api/v1/companion/store(?:\s|/)", updated[start:end]):
        raise ValueError("Existing inline companion routes require operator review")
    if directive.strip() not in updated and "include /etc/nginx/snippets/niuren-companion-store*.conf;" not in updated:
        block = updated[start:end]
        anchor = re.search(r"(?m)^\s*server_name\s+[^;]+;", block)
        if not anchor:
            raise ValueError("Existing site layout requires operator review")
        position = start + anchor.end()
        updated = updated[:position] + "\n\n" + directive + updated[position:]
    if "--check" in sys.argv:
        print("Active website proxy selected; companion-store-only configuration can be installed.")
        return
    port = "3000"
    for line in (root / ".env").read_text().splitlines():
        if line.startswith("WEB_PORT="):
            port = line.split("=", 1)[1]
    if not port.isdigit() or not 1 <= int(port) <= 65535:
        raise ValueError("Invalid website proxy port")
    backup = root / "runtime/companion-store-release" / ("nginx-before-" + sha)
    backup.mkdir(mode=0o700, parents=True, exist_ok=True)
    (backup / "site.conf").write_bytes(original)
    os.chmod(backup / "site.conf", 0o600)
    if old_snippet is not None:
        (backup / "companion-store.conf").write_bytes(old_snippet)
        os.chmod(backup / "companion-store.conf", 0o600)
    try:
        snippet.parent.mkdir(parents=True, exist_ok=True)
        snippet.write_text(rules.replace("http://niuren_nextjs", "http://127.0.0.1:" + port))
        os.chmod(snippet, 0o644)
        site.write_text(updated)
        subprocess.run(["nginx", "-t"], check=True, capture_output=True)
        subprocess.run(["systemctl", "reload", "nginx"], check=True, capture_output=True)
    except Exception:
        site.write_bytes(original)
        if old_snippet is None:
            snippet.unlink(missing_ok=True)
        else:
            snippet.write_bytes(old_snippet)
        subprocess.run(["nginx", "-t"], capture_output=True)
        subprocess.run(["systemctl", "reload", "nginx"], capture_output=True)
        raise
    print("Companion-store-only Nginx routes installed, configuration checked and reloaded.")

if __name__ == "__main__":
    try:
        main()
    except Exception:
        sys.exit("Companion store Nginx install failed; prior configuration restored or left unchanged.")
