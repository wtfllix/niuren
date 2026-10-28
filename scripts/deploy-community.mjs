import fs from 'node:fs/promises';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildAdminSyncScript, buildFeatureSyncScript, readPrivateAdminIds, readPrivateFeatureSettings } from './community-private-config.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const [mode = 'release', origin = 'https://xns.niu123.net'] = process.argv.slice(2);
if (!['prepare', 'release'].includes(mode) || process.argv.length > 4) throw new Error('Usage: node scripts/deploy-community.mjs [prepare|release] [https://subdomain.niu123.net]');
if (!/^https:\/\/[a-z0-9-]+\.niu123\.net$/.test(origin)) throw new Error('Invalid community origin');
const targetLines = (await fs.readFile(path.join(root, '.deploy-target'), 'utf8')).trim().split(/\r?\n/);
const target = process.env.NIUREN_DEPLOY_TARGET || targetLines[0].trim();
const port = process.env.NIUREN_SSH_PORT || targetLines[1]?.trim() || '22';
if (!/^\d+$/.test(port)) throw new Error('Invalid SSH port');
const sha = execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
if (!/^[a-f0-9]{7}$/.test(sha)) throw new Error('Invalid release SHA');
const script = await fs.readFile(path.join(root, 'deploy/community/release.py'), 'utf8');
const privateEnvironment = path.join(root, 'deploy/community/.env.local');
const adminIds = mode === 'release'
  ? await readPrivateAdminIds(path.join(root, '.local/community/admin-access/community-admin.env'))
  : null;
const featureSettings = mode === 'release' ? await readPrivateFeatureSettings(privateEnvironment) : null;
const sshArgs = remoteArgs => [
  '-F', '/dev/null',
  '-i', process.env.NIUREN_SSH_KEY || '/home/lx/.ssh/id_ed25519',
  '-o', 'IdentitiesOnly=yes',
  '-o', 'BatchMode=yes',
  '-p', port,
  target,
  ...remoteArgs
];
function runRemote(remoteArgs, input, label) {
  return new Promise((resolve, reject) => {
    const ssh = spawn('ssh', sshArgs(remoteArgs), { cwd: root, stdio: ['pipe', 'pipe', 'pipe'] });
    ssh.stdin.end(input);
    ssh.stdout.on('data', chunk => process.stdout.write(chunk));
    ssh.stderr.on('data', chunk => process.stderr.write(chunk.toString().replaceAll(target, '[private-target]').replaceAll(target.split('@').at(-1), '[private-host]')));
    ssh.on('error', () => reject(new Error(label + ' SSH connection failed')));
    ssh.on('close', code => code === 0 ? resolve() : reject(new Error(label + ' failed')));
  });
}

try {
  if (adminIds) {
    await runRemote(['python3', '-'], buildAdminSyncScript(adminIds, sha), 'Community administrator binding sync');
  } else if (mode === 'release') {
    console.log('Community administrator bindings: private allowlist absent; preserving server settings.');
  }
  if (featureSettings && Object.keys(featureSettings).length) {
    await runRemote(['python3', '-'], buildFeatureSyncScript(featureSettings, sha), 'Community feature setting sync');
  }
  await runRemote(['python3', '-', '/opt/niuren', sha, origin, mode], script, 'Community deployment');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
