#!/usr/bin/env python3
"""Exercise anonymous read and rejected write through the actual reverse proxy.

Never creates scores or uses real account credentials. Optional origin address
checks the VPS's TLS virtual host before marking a release healthy.
"""
import json
import subprocess
import sys
from urllib.parse import urlsplit

base = sys.argv[1].rstrip('/')
origin = urlsplit(base)
if origin.scheme not in ('http', 'https') or not origin.hostname:
    sys.exit('Invalid API probe URL')

def probe(path, post=False):
    command = ['curl', '--silent', '--show-error', '--max-time', '15', '--write-out', '\n%{http_code}']
    if len(sys.argv) > 2:
        if sys.argv[2] != '127.0.0.1':
            sys.exit('Origin probe only permits loopback')
        # Cloudflare Origin CA certificates are checked by Cloudflare, not the local trust store.
        command += ['--insecure']
        command += ['--resolve', f'{origin.hostname}:{origin.port or (443 if origin.scheme == "https" else 80)}:{sys.argv[2]}']
    if post:
        command += ['--request', 'POST', '--header', f'Origin: {base}', '--header', 'Content-Type: application/json', '--data', '{}']
    body, status = subprocess.check_output(command + [base + path], text=True).rsplit('\n', 1)
    return json.loads(body), int(status)

board, status = probe('/api/v1/merge-calf/leaderboard')
if status != 200 or board.get('error') or not isinstance(board.get('entries'), list):
    sys.exit('Leaderboard read probe failed')
# Disabled authentication deliberately has no active board.
if board.get('enabled') and not isinstance(board.get('total'), int):
    sys.exit('Leaderboard response contract failed')
body, status = probe('/api/v1/merge-calf/scores', post=True)
if status != 401 or not isinstance(body.get('error'), str):
    sys.exit('Score POST must reach application authentication and return JSON 401')
print('Merge calf public API read/authentication probes passed.')
