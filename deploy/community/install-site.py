#!/usr/bin/env python3
"""Install an independent community virtual host using the main site's existing TLS pair."""
import os
import re
import runpy
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit

def main():
    root, sha, community_url = Path(sys.argv[1]), sys.argv[2], sys.argv[3]
    url = urlsplit(community_url)
    if not re.fullmatch(r"[a-f0-9]{7}", sha) or url.scheme != "https" or not url.hostname or not re.fullmatch(r"[a-z0-9-]+\.niu123\.net", url.hostname) or url.path not in ("", "/") or url.query or url.fragment or url.username or url.password or url.port:
        raise ValueError("Invalid community origin/release")
    helper = runpy.run_path(str(root / "deploy/nginx/install-community-locations.py"))
    site, start, end = helper["active_site"]()
    block = site.read_text()[start:end]
    cert = re.search(r"(?m)^\s*ssl_certificate\s+([^;]+);", block)
    key = re.search(r"(?m)^\s*ssl_certificate_key\s+([^;]+);", block)
    if not cert or not key:
        raise ValueError("Main-site certificate pair unavailable")
    certificate, private_key = cert[1].strip(), key[1].strip()
    for value in [certificate, private_key]:
        if not re.fullmatch(r"/[A-Za-z0-9_./-]+", value) or not Path(value).is_file():
            raise ValueError("Certificate path requires review")
    match = subprocess.run(["openssl", "x509", "-in", certificate, "-noout", "-checkhost", url.hostname], check=True, capture_output=True, text=True)
    if "does match certificate" not in match.stdout:
        raise ValueError("Existing certificate does not cover community hostname")
    port = "3080"
    for line in (root / "deploy/community/.env.local").read_text().splitlines():
        if line.startswith("COMMUNITY_PORT="):
            port = line.split("=", 1)[1].strip()
    if not port.isdigit() or not 1024 <= int(port) <= 65535:
        raise ValueError("Invalid community port")
    content = f'''# Managed by niuren community installer.
server {{
    listen 80;
    server_name {url.hostname};
    return 301 https://{url.hostname}$request_uri;
}}
server {{
    listen 443 ssl;
    server_name {url.hostname};
    ssl_certificate {certificate};
    ssl_certificate_key {private_key};
    client_max_body_size 100m;
    add_header Referrer-Policy no-referrer always;
    location = /api/internal/bot-content {{
        client_max_body_size 128k;
        limit_req zone=niuren_per_ip burst=20 nodelay;
        proxy_pass http://127.0.0.1:{port};
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_cache off;
    }}
    location = /api/internal/bot-media {{
        client_max_body_size 10m;
        limit_req zone=niuren_per_ip burst=20 nodelay;
        proxy_pass http://127.0.0.1:{port};
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_cache off;
    }}
    location ^~ /api/niuren/ {{
        access_log off;
        proxy_pass http://127.0.0.1:{port};
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_cache off;
    }}
    location / {{
        proxy_pass http://127.0.0.1:{port};
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto https;
    }}
}}
'''
    target = Path("/etc/nginx/sites-available/niuren-community.conf")
    enabled = Path("/etc/nginx/sites-enabled/niuren-community.conf")
    original = target.read_bytes() if target.exists() else None
    if original is not None and not original.startswith(b"# Managed by niuren community installer."):
        raise ValueError("Existing unmanaged community site")
    if enabled.exists() and (not enabled.is_symlink() or enabled.resolve() != target):
        raise ValueError("Existing community link requires review")
    backup = root / "runtime/community-release" / ("site-before-" + sha)
    backup.mkdir(parents=True, exist_ok=True, mode=0o700)
    if original is not None:
        (backup / "community-site.conf").write_bytes(original)
        os.chmod(backup / "community-site.conf", 0o600)
    if "--check" in sys.argv:
        print("Community domain, existing TLS and virtual-host target validated.")
        return
    existed = enabled.exists()
    try:
        target.write_text(content)
        if not existed:
            enabled.symlink_to(target)
        subprocess.run(["nginx", "-t"], check=True, capture_output=True)
        subprocess.run(["systemctl", "reload", "nginx"], check=True, capture_output=True)
    except Exception:
        if original is None:
            target.unlink(missing_ok=True)
        else:
            target.write_bytes(original)
        if not existed:
            enabled.unlink(missing_ok=True)
        subprocess.run(["nginx", "-t"], capture_output=True)
        subprocess.run(["systemctl", "reload", "nginx"], capture_output=True)
        raise
    print("Community HTTPS virtual host installed and checked.")

if __name__ == "__main__":
    try:
        main()
    except Exception:
        sys.exit("Community virtual-host installation failed; configuration restored or left unchanged.")
