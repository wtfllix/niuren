import { afterEach, beforeEach, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

let scratch;
beforeEach(async () => {
  scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'niuren-backup-test-'));
  await fs.mkdir(path.join(scratch, 'bin'));
  await fs.mkdir(path.join(scratch, 'uploads'));
  await fs.writeFile(path.join(scratch, 'uploads/example.txt'), 'retained original upload');
  await fs.writeFile(path.join(scratch, 'test.env'), '# test only');
  await fs.writeFile(path.join(scratch, 'bin/docker'), `#!/usr/bin/env bash
set -eu
printf '%s\\n' "$*" >> "$TEST_DOCKER_LOG"
case "$*" in
  *'ps --status running'*) echo test-backend ;;
  *verify-local*) [[ "\${TEST_VERIFY_FAIL:-0}" != 1 ]] || exit 1; echo '{"verified":1}' ;;
  *mysqldump*) echo 'CREATE TABLE backup_test (id INTEGER);' ;;
  *'--entrypoint tar'*) exec tar -czf - -C "$TEST_UPLOADS" . ;;
esac
`, { mode: 0o755 });
});
afterEach(async () => { await fs.rm(scratch, { recursive: true, force: true }); });
function backup(extra = {}) {
  return spawnSync('bash', [fileURLToPath(new URL('../deploy/community/backup.sh', import.meta.url))], {
    env: { ...process.env, PATH: `${path.join(scratch, 'bin')}:${process.env.PATH}`, COMMUNITY_ENV_FILE: path.join(scratch, 'test.env'), COMMUNITY_BACKUP_DIR: path.join(scratch, 'backups'), TEST_DOCKER_LOG: path.join(scratch, 'commands.log'), TEST_UPLOADS: path.join(scratch, 'uploads'), ...extra }, encoding: 'utf8'
  });
}
it('backs up the database and uploads together, verifies checksums and resumes the backend', async () => {
  const result = backup(); expect(result.status, result.stderr).toBe(0);
  const [name] = await fs.readdir(path.join(scratch, 'backups')); expect(name).not.toContain('incomplete');
  const directory = path.join(scratch, 'backups', name);
  expect(await fs.readdir(directory)).toEqual(expect.arrayContaining(['database.sql.gz', 'uploads.tar.gz', 'media-check.json', 'SHA256SUMS']));
  execFileSync('sha256sum', ['-c', 'SHA256SUMS'], { cwd: directory });
  expect(execFileSync('tar', ['-xOzf', path.join(directory, 'uploads.tar.gz'), './example.txt'], { encoding: 'utf8' })).toBe('retained original upload');
  expect((await fs.stat(directory)).mode & 0o077).toBe(0);
  const log = await fs.readFile(path.join(scratch, 'commands.log'), 'utf8');
  expect(log.indexOf('stop backend')).toBeLessThan(log.indexOf('mysqldump'));
  expect(log.trim().endsWith('start backend')).toBe(true);
});
it('resumes the backend and leaves no completed backup when file verification fails', async () => {
  const result = backup({ TEST_VERIFY_FAIL: '1' }); expect(result.status).not.toBe(0);
  const names = await fs.readdir(path.join(scratch, 'backups'));
  expect(names.every(name => name.startsWith('.incomplete-'))).toBe(true);
  const log = await fs.readFile(path.join(scratch, 'commands.log'), 'utf8');
  expect(log).not.toContain('mysqldump'); expect(log.trim().endsWith('start backend')).toBe(true);
});
