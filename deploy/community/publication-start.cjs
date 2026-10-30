// SPDX-License-Identifier: AGPL-3.0-or-later
// Run before loading routes, accepting HTTP, or starting moderation/patrol timers.
const { pool } = require('./config/config');
require('./niuren-migrate.cjs').migrate(pool).then(() => require('./app.js')).catch(async () => {
  console.error('社区数据库迁移失败，服务未启动。请检查迁移账本与 schema。');
  process.exitCode = 1;
  await pool.end();
});
