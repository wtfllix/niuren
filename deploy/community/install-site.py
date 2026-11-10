#!/usr/bin/env python3
"""Install an independent community virtual host with a trusted TLS certificate for its hostname."""
import os
import re
import runpy
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit

def covers(certificate, hostname):
    host = subprocess.run(
        ["openssl", "x509", "-in", str(certificate), "-noout", "-checkhost", hostname],
        capture_output=True, text=True)
    expiry = subprocess.run(
        ["openssl", "x509", "-in", str(certificate), "-noout", "-checkend", "0"],
        capture_output=True, text=True)
    return host.returncode == 0 and "does match certificate" in host.stdout and expiry.returncode == 0

def fingerprint(certificate):
    result = subprocess.run(
        ["openssl", "x509", "-in", str(certificate), "-noout", "-fingerprint", "-sha256"],
        check=True, capture_output=True, text=True)
    return result.stdout.strip().split("=", 1)[-1].strip()

def served_fingerprint(hostname):
    try:
        result = subprocess.run(
            ["openssl", "s_client", "-connect", "127.0.0.1:443", "-servername", hostname],
            input="", capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.SubprocessError):
        return None
    leaf = re.search(r"-----BEGIN CERTIFICATE-----.*?-----END CERTIFICATE-----", result.stdout, re.S)
    if not leaf:
        return None
    parsed = subprocess.run(
        ["openssl", "x509", "-noout", "-fingerprint", "-sha256"],
        input=leaf.group(0), capture_output=True, text=True)
    return parsed.stdout.strip().split("=", 1)[-1].strip() if parsed.returncode == 0 else None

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
    main_pair = None
    if cert and key:
        main_pair = (cert[1].strip(), key[1].strip())
        for value in main_pair:
            if not re.fullmatch(r"/[A-Za-z0-9_./-]+", value) or not Path(value).is_file():
                raise ValueError("Certificate path requires review")
    # The community hostname is reached directly, so a publicly trusted certificate
    # must win over the main site's Cloudflare Origin pair. Never fall back to an
    # expired or mismatched certificate: fail before touching the running site.
    community_certificate = Path("/etc/letsencrypt/live") / url.hostname
    if community_certificate.is_dir():
        pair = (community_certificate / "fullchain.pem", community_certificate / "privkey.pem")
        if not all(item.is_file() for item in pair) or not covers(pair[0], url.hostname):
            raise ValueError("Community TLS certificate is missing, expired or does not cover the hostname")
        certificate, private_key = str(pair[0]), str(pair[1])
    elif main_pair and covers(main_pair[0], url.hostname):
        certificate, private_key = main_pair
    else:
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
        expected = fingerprint(certificate)
        for _ in range(20):
            if served_fingerprint(url.hostname) == expected:
                break
            time.sleep(0.5)
        else:
            raise ValueError("Served community certificate does not match the configured certificate")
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
