import fs from 'node:fs/promises';

const key = 'COMMUNITY_ADMIN_MAIN_IDS';
const mainIdPattern = /^[A-Za-z0-9_-]{1,128}$/;

export function parsePrivateAdminIds(text) {
  const matches = text.split(/\r?\n/).filter(line => line.startsWith(key + '='));
  if (matches.length !== 1) throw new Error('Private administrator file must contain exactly one ' + key);
  const ids = matches[0].slice(key.length + 1).split(',').map(value => value.trim()).filter(Boolean);
  if (!ids.length) throw new Error('Private community administrator allowlist is empty');
  if (ids.some(id => !mainIdPattern.test(id))) throw new Error('Private community administrator ID is invalid');
  if (new Set(ids).size !== ids.length) throw new Error('Private community administrator allowlist contains duplicates');
  return ids;
}

export async function readPrivateAdminIds(file) {
  let stat;
  try {
    stat = await fs.stat(file);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  if (!stat.isFile() || (stat.mode & 0o077) !== 0) throw new Error('Private community administrator file must be mode 0600 or stricter');
  return parsePrivateAdminIds(await fs.readFile(file, 'utf8'));
}

export function buildAdminSyncScript(ids, sha) {
  return `import json
import os
import re
import tempfile
from pathlib import Path

root = Path('/opt/niuren')
path = root / 'deploy/community/.env.local'
ids = json.loads(${JSON.stringify(JSON.stringify(ids))})
if not ids or any(not re.fullmatch(r'[A-Za-z0-9_-]{1,128}', value) for value in ids):
    raise SystemExit('Community administrator binding input is invalid')
if not path.is_file():
    raise SystemExit('Community environment file is missing; run prepare first')
backup = root / 'runtime/community-release' / ('admin-bindings-before-${sha}')
backup.mkdir(parents=True, exist_ok=True, mode=0o700)
snapshot = backup / 'community.env'
if not snapshot.exists():
    snapshot.write_bytes(path.read_bytes())
    os.chmod(snapshot, 0o600)
lines = path.read_text().splitlines()
value = ','.join(ids)
found = False
for index, line in enumerate(lines):
    if line.startswith('COMMUNITY_ADMIN_MAIN_IDS='):
        lines[index] = 'COMMUNITY_ADMIN_MAIN_IDS=' + value
        found = True
        break
if not found:
    lines.append('COMMUNITY_ADMIN_MAIN_IDS=' + value)
with tempfile.NamedTemporaryFile('w', dir=path.parent, delete=False) as handle:
    handle.write('\\n'.join(lines) + '\\n')
    temporary = Path(handle.name)
os.chmod(temporary, 0o600)
temporary.replace(path)
print('Community administrator bindings synchronized: ' + str(len(ids)), flush=True)
`;
}
