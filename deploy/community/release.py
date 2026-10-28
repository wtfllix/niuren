#!/usr/bin/env python3
"""Prepare private community settings or deploy exact-SHA community images after the normal main-site release."""
import datetime
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

def values(file):
    result = {}
    if file.exists():
        for line in file.read_text().splitlines():
            if '=' in line and not line.lstrip().startswith('#'):
                key, value = line.split('=', 1)
                result[key] = value.strip().strip('"').strip("'")
    return result

def update_private(file, updates):
    lines = file.read_text().splitlines() if file.exists() else []
    pending = dict(updates)
    for i, line in enumerate(lines):
        key = line.split('=', 1)[0]
        if key in pending:
            lines[i] = key + '=' + pending.pop(key)
    lines += [key + '=' + value for key, value in pending.items()]
    file.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile('w', dir=file.parent, delete=False) as handle:
        handle.write('\n'.join(lines) + '\n')
        temporary = Path(handle.name)
    os.chmod(temporary, 0o600)
    temporary.replace(file)

def administrator_ids(value):
    ids = {item.strip() for item in value.split(',') if item.strip()}
    if len(ids) > 50 or any(not re.fullmatch(r'[A-Za-z0-9_-]{1,128}', item) for item in ids):
        raise ValueError('Invalid community administrator allowlist')
    return ids

def run(args, input=None, timeout=300):
    result = subprocess.run(args, input=input, capture_output=True, text=True, timeout=timeout)
    if result.returncode:
        # Docker/HTTP failures can include sensitive configuration; identify only the stage.
        diagnostic = next((line for line in result.stderr.splitlines() if line.startswith('Live community verification failed at stage:')), '')
        raise RuntimeError(diagnostic or ('Community command failed: ' + args[0]))
    return result.stdout

def main():
    root, sha, origin, mode = Path(sys.argv[1]), sys.argv[2], sys.argv[3], sys.argv[4]
    url = urlsplit(origin)
    if not root.is_absolute() or not re.fullmatch(r'[a-f0-9]{7}', sha) or url.scheme != 'https' or not url.hostname or not re.fullmatch(r'[a-z0-9-]+\.niu123\.net', url.hostname) or url.path not in ('', '/') or url.username or url.password or url.query or url.fragment or url.port or mode not in ['prepare', 'release']:
        raise ValueError('Invalid release parameters')
    origin = 'https://' + url.hostname
    os.chdir(root)
    directory = root / 'deploy/community'
    directory.mkdir(parents=True, exist_ok=True)
    main_file = root / '.env'
    community_file = directory / '.env.local'
    master = values(main_file)
    settings = values(community_file)
    expected_admin_ids = administrator_ids(settings.get('COMMUNITY_ADMIN_MAIN_IDS', ''))
    moderation_enabled = settings.get('COMMUNITY_MODERATION_ENABLED', 'false')
    if moderation_enabled not in ['true', 'false']:
        raise ValueError('Invalid community moderation setting')
    if moderation_enabled == 'true' and (not settings.get('COMMUNITY_MODERATION_ACCESS_KEY_ID') or not settings.get('COMMUNITY_MODERATION_ACCESS_KEY_SECRET')):
        raise ValueError('Community moderation credentials are incomplete')
    if not main_file.exists() or master.get('AUTH_ENABLED') != 'true':
        raise ValueError('Main-site authentication must already be enabled')
    for configured in [master.get('COMMUNITY_URL'), settings.get('COMMUNITY_URL')]:
        if configured and configured.rstrip('/') != origin:
            raise ValueError('Existing community origin differs')
    existing = [s for s in [master.get('COMMUNITY_SSO_SECRET'), settings.get('COMMUNITY_SSO_SECRET')] if s]
    if len(set(existing)) > 1:
        raise ValueError('Existing SSO secrets differ')
    sso = existing[0] if existing else secrets.token_hex(32)
    if len(sso) < 32:
        raise ValueError('SSO secret too short')
    if mode == 'prepare':
        backup = root / 'runtime/community-release' / ('settings-before-' + sha)
        backup.mkdir(parents=True, exist_ok=True, mode=0o700)
        for file, name in [(main_file, 'main.env'), (community_file, 'community.env')]:
            if file.exists() and not (backup / name).exists():
                shutil.copyfile(file, backup / name)
                os.chmod(backup / name, 0o600)
        updates = {
            'COMMUNITY_URL': origin, 'NIUREN_SITE_URL': 'https://niu123.net',
            'COMMUNITY_SSO_SECRET': sso, 'COMMUNITY_PORT': settings.get('COMMUNITY_PORT', '3080'),
            'MYSQL_ROOT_PASSWORD': settings.get('MYSQL_ROOT_PASSWORD') or secrets.token_hex(32),
            'DB_PASSWORD': settings.get('DB_PASSWORD') or secrets.token_hex(32),
            'JWT_SECRET': settings.get('JWT_SECRET') or secrets.token_hex(32),
            'COMMUNITY_ADMIN_USERNAME': settings.get('COMMUNITY_ADMIN_USERNAME', 'niuren-admin'),
            'COMMUNITY_ADMIN_PASSWORD': settings.get('COMMUNITY_ADMIN_PASSWORD') or secrets.token_hex(24),
            'COMMUNITY_IMAGE_TAG': settings.get('COMMUNITY_IMAGE_TAG', 'sha-' + sha),
            'COMMUNITY_MEDIA_WRITE_STORAGE': settings.get('COMMUNITY_MEDIA_WRITE_STORAGE', 'local'),
            'COMMUNITY_VIDEO_ENABLED': settings.get('COMMUNITY_VIDEO_ENABLED', 'false'),
        }
        update_private(community_file, updates)
        update_private(main_file, {'COMMUNITY_URL': origin, 'COMMUNITY_SSO_SECRET': sso})
        print('Private community settings prepared; administrator credentials remain in the ignored server-side environment file.', flush=True)
        return
    if master.get('IMAGE_TAG') != 'sha-' + sha or not master.get('COMMUNITY_SSO_SECRET'):
        raise ValueError('Run the standard exact-SHA main-site release first')
    compose = ['docker', 'compose', '--env-file', str(community_file), '-f', str(directory / 'compose.production.yaml')]
    backend = 'ghcr.io/wtfllix/niuren:community-backend-sha-' + sha
    frontend = 'ghcr.io/wtfllix/niuren:community-frontend-sha-' + sha
    for image, label in [(backend, 'backend'), (frontend, 'frontend')]:
        print('Waiting for exact-SHA community ' + label + ' image.', flush=True)
        for attempt in range(60):
            pull = subprocess.run(['docker', 'pull', image], capture_output=True, text=True, timeout=240)
            if pull.returncode == 0:
                break
            print('Community image not published yet; retrying.', flush=True)
            time.sleep(15)
        else:
            raise RuntimeError('Community image publication timed out')
    run(['docker', 'pull', 'mysql:8.0'])
    if shutil.disk_usage(root).free < 1024 ** 3:
        raise RuntimeError('Less than 1 GiB disk space remains; no existing images were deleted')
    container = run(['docker', 'create', backend]).strip()
    try:
        pending = directory / 'init-database.sql.pending'
        run(['docker', 'cp', container + ':/app/scripts/init-database.sql', str(pending)])
        if 'INSERT INTO `admin`' in pending.read_text():
            raise RuntimeError('Image contains an upstream default administrator')
        pending.replace(directory / 'init-database.sql')
    finally:
        run(['docker', 'rm', container])
    old_tag = settings.get('COMMUNITY_IMAGE_TAG')
    previous_container = run(compose + ['ps', '-q', 'backend']).strip()
    visible = settings.get('COMMUNITY_ENTRY_VISIBLE', 'false')
    if visible not in ['true', 'false']:
        raise ValueError('COMMUNITY_ENTRY_VISIBLE must be true or false')
    if previous_container:
        print('Backing up the current community database and uploads before upgrade.', flush=True)
        run(['bash', str(directory / 'backup.sh')], timeout=300)
    update_private(community_file, {'COMMUNITY_IMAGE_TAG': 'sha-' + sha})
    try:
        print('Starting independent community database and services.', flush=True)
        run(compose + ['up', '-d', '--no-build', '--wait', '--wait-timeout', '240'], timeout=300)
        for schema in ['bridge.sql', 'media.sql', 'moderation.sql']:
            run(compose + ['exec', '-T', 'mysql', 'sh', '-c', 'MYSQL_PWD="$MYSQL_PASSWORD" exec mysql --default-character-set=utf8mb4 -u "$MYSQL_USER" "$MYSQL_DATABASE"'], input=(directory / schema).read_text())
        running_admin_ids = administrator_ids(run(compose + ['exec', '-T', 'backend', 'printenv', 'COMMUNITY_ADMIN_MAIN_IDS']))
        if running_admin_ids != expected_admin_ids:
            raise RuntimeError('Community administrator bindings were not loaded')
        for main_id in expected_admin_ids:
            query = "SELECT COUNT(*) FROM niuren_accounts a JOIN users u ON u.id=a.user_id WHERE a.main_id='" + main_id + "' AND u.is_active=1;"
            mapped = run(compose + ['exec', '-T', 'mysql', 'sh', '-c', 'MYSQL_PWD="$MYSQL_PASSWORD" exec mysql --default-character-set=utf8mb4 -N -B -u "$MYSQL_USER" "$MYSQL_DATABASE"'], input=query).strip()
            if mapped != '1':
                raise RuntimeError('Community administrator binding has no active mapped account')
        print('Community administrator bindings verified: ' + str(len(expected_admin_ids)), flush=True)
        runtime_moderation = run(compose + ['exec', '-T', 'backend', 'printenv', 'COMMUNITY_MODERATION_ENABLED']).strip()
        if runtime_moderation != moderation_enabled:
            raise RuntimeError('Community moderation setting was not loaded')
        if moderation_enabled == 'true':
            for name in ['COMMUNITY_MODERATION_ACCESS_KEY_ID', 'COMMUNITY_MODERATION_ACCESS_KEY_SECRET']:
                if run(compose + ['exec', '-T', 'backend', 'printenv', name]).strip() != settings[name]:
                    raise RuntimeError('Community moderation credentials were not loaded')
        print('Community moderation runtime: ' + ('enabled' if moderation_enabled == 'true' else 'disabled'), flush=True)
        run(compose + ['exec', '-T', 'backend', 'node', 'niuren-bootstrap-admin.cjs'], input=json.dumps({'username': settings['COMMUNITY_ADMIN_USERNAME'], 'password': settings['COMMUNITY_ADMIN_PASSWORD']}))
        run(['python3', str(directory / 'install-site.py'), str(root), sha, origin])
        request = urllib.request.Request(origin + '/api/health', headers={'Cache-Control': 'no-cache', 'User-Agent': 'niuren-community-release/1.0'})
        with urllib.request.urlopen(request, timeout=20) as response:
            if response.status != 200:
                raise RuntimeError('Community public health check failed')
        print('Community HTTPS health passed; running isolated login/publishing checks.', flush=True)
        print(run(['python3', str(directory / 'smoke.py'), str(root), origin], timeout=180), end='', flush=True)
        print('Creating the first database and uploads backup.', flush=True)
        run(['bash', str(directory / 'backup.sh')], timeout=300)
        # The backup restarts the backend asynchronously; wait before opening the entry.
        run(compose + ['up', '-d', '--no-build', '--wait', '--wait-timeout', '240'], timeout=300)
        marker = 'ready' if visible == 'true' else 'pending'
        run(compose + ['exec', '-T', 'backend', 'node', '-e', "require('fs').writeFileSync('/app/uploads/.community-ready'," + json.dumps(marker) + ",{mode:0o600})"])
        status_request = urllib.request.Request('https://niu123.net/api/community/status', headers={'Cache-Control': 'no-cache', 'User-Agent': 'niuren-community-release/1.0'})
        public_status = json.load(urllib.request.urlopen(status_request, timeout=20))
        if public_status.get('enabled') is not (visible == 'true'):
            raise RuntimeError('Main-site community entry visibility did not match configuration')
        report = root / 'runtime/community-release' / ('verified-' + sha + '.json')
        report.write_text(json.dumps({'sha': sha, 'origin': origin, 'entry_visible': visible == 'true', 'verified_at': datetime.datetime.now(datetime.timezone.utc).isoformat()}))
        print('Community deployed and verified: ' + origin, flush=True)
        print('Main-site community entry: ' + ('visible' if visible == 'true' else 'hidden'), flush=True)
    except Exception:
        # Keep persistent data and all release images. Do not present an unverified community entry.
        subprocess.run(compose + ['exec', '-T', 'backend', 'node', '-e', "require('fs').writeFileSync('/app/uploads/.community-ready','pending\\n',{mode:0o600})"], capture_output=True)
        if previous_container and old_tag and old_tag != 'sha-' + sha:
            update_private(community_file, {'COMMUNITY_IMAGE_TAG': old_tag})
            subprocess.run(compose + ['up', '-d', '--no-build'], capture_output=True)
        raise

if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print('Community deployment stopped: ' + (str(error) if isinstance(error, (ValueError, RuntimeError)) else type(error).__name__), file=sys.stderr)
        sys.exit(1)
