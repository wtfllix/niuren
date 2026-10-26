// SPDX-License-Identifier: AGPL-3.0-or-later
const { store } = require('./niuren-media.cjs');
const { pool } = require('./config/config');

async function main(args) {
  const [command = 'status', ...keys] = args;
  if (['status', 'plan-oss', 'verify-local', 'index-local'].includes(command) && keys.length) throw new Error('This command takes no keys');
  const media = store();
  if (command === 'index-local') return media.indexLocal();
  if (command === 'verify-local') return media.verifyLocal();
  if (command === 'status' || command === 'plan-oss') {
    const inventory = await media.inventory();
    if (command === 'plan-oss') return { dryRun: true, files: inventory.files.filter(r => !r.retired_at && r.storage_provider === 'local').map(r => ({ key: r.media_key, bytes: Number(r.byte_size), sha256: r.sha256, copied: Boolean(r.oss_verified_at) })) };
    return { count: inventory.count, bytes: inventory.bytes, freeBytes: inventory.freeBytes, reserveBytes: inventory.reserveBytes,
      local: inventory.files.filter(r => !r.retired_at && r.storage_provider === 'local').length,
      oss: inventory.files.filter(r => !r.retired_at && r.storage_provider === 'oss').length,
      retired: inventory.files.filter(r => r.retired_at).length };
  }
  const operations = { 'copy-oss': 'copyToOss', 'activate-oss': 'activateOss', 'rollback-local': 'rollbackLocal' };
  if (!operations[command] || !keys.length) throw new Error('Usage: status | plan-oss | index-local | verify-local | copy-oss KEY... | activate-oss KEY... | rollback-local KEY...');
  const results = [];
  for (const key of keys) results.push(await media[operations[command]](key));
  return { results };
}
if (require.main === module) {
  main(process.argv.slice(2)).then(result => console.log(JSON.stringify(result, null, 2))).catch(() => {
    // SDK errors can contain signed URLs, so never print raw exceptions.
    console.error('社区媒体操作失败，未自动删除本地文件或覆盖 OSS 对象。检查配置、文件完整性与迁移步骤。');
    process.exitCode = 1;
  }).finally(() => pool.end());
}
module.exports = { main };
