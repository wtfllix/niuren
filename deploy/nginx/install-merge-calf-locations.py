#!/usr/bin/env python3
"""Install just the merge calf proxy rules, preserving the existing site config."""
import os
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit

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


def active_site(base_url):
    origin = urlsplit(base_url)
    if origin.scheme not in ("http", "https") or not origin.hostname:
        raise ValueError("Invalid site URL")
    site_names = {origin.hostname}
    if not origin.hostname.startswith("www."):
        site_names.add("www." + origin.hostname)
    config = subprocess.run(["nginx", "-T"], check=True, capture_output=True, text=True).stdout
    parts = re.split(r"(?m)^# configuration file (.+):\n", config)
    candidates = []
    for index in range(1, len(parts), 2):
        path, text = parts[index], parts[index + 1]
        for start, end, block in server_blocks(text):
            names = re.findall(r"(?m)^\s*server_name\s+([^;]+);", block)
            if not any(set(namestr.split()) & site_names for namestr in names):
                continue
            if "proxy_pass" in block:
                candidates.append((Path(path).resolve(), start, end))
    if len(candidates) != 1 or not str(candidates[0][0]).startswith("/etc/nginx/"):
        raise ValueError("Active website proxy requires operator review")
    return candidates[0]


def main():
    root, sha = Path(sys.argv[1]), sys.argv[2]
    base_url = sys.argv[3] if len(sys.argv) > 3 else "https://niu123.net"
    if not re.fullmatch(r"[a-f0-9]{7}", sha):
        raise ValueError("Invalid release identifier")
    site, start, end = active_site(base_url)
    snippet = Path("/etc/nginx/snippets/niuren-merge-calf.conf")
    directive = "    include /etc/nginx/snippets/niuren-merge-calf.conf;\n\n"
    original = site.read_bytes()
    old_snippet = snippet.read_bytes() if snippet.exists() else None
    updated = original.decode()
    rules = (root / "deploy/nginx/merge-calf-locations.conf").read_text()
    # Fresh installs may already contain the exact inline rules from the template.
    # Replace those with the include instead of creating duplicate locations.
    if rules in updated:
        updated = updated.replace(rules, directive, 1)
    elif re.search(r"location\s+=\s+/api/v1/merge-calf/(?:scores|leaderboard)", updated[start:end]):
        raise ValueError("Existing inline merge calf routes require operator review")
    if directive.strip() not in updated and "include /etc/nginx/snippets/niuren-merge-calf*.conf;" not in updated:
        block = updated[start:end]
        anchor = re.search(r"(?m)^\s*server_name\s+[^;]+;", block)
        if not anchor:
            raise ValueError("Existing site layout requires operator review")
        position = start + anchor.end()
        updated = updated[:position] + "\n\n" + directive + updated[position:]
    if "--check" in sys.argv:
        print("Active website proxy selected; merge-calf-only configuration can be installed.")
        return
    port = "3000"
    for line in (root / ".env").read_text().splitlines():
        if line.startswith("WEB_PORT="):
            port = line.split("=", 1)[1]
    if not port.isdigit() or not 1 <= int(port) <= 65535:
        raise ValueError("Invalid website proxy port")
    backup = root / "runtime/merge-calf-release" / ("nginx-before-" + sha)
    backup.mkdir(mode=0o700, parents=True, exist_ok=True)
    (backup / "site.conf").write_bytes(original)
    os.chmod(backup / "site.conf", 0o600)
    if old_snippet is not None:
        (backup / "merge-calf.conf").write_bytes(old_snippet)
        os.chmod(backup / "merge-calf.conf", 0o600)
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
    print("Merge-calf-only Nginx routes installed, configuration checked and reloaded.")

if __name__ == "__main__":
    try:
        main()
    except Exception:
        sys.exit("Merge calf Nginx install failed; prior configuration restored or left unchanged.")
