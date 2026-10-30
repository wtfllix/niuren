// SPDX-License-Identifier: AGPL-3.0-or-later
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');

async function migrate(pool, directory = path.join(__dirname, 'niuren-migrations')) {
  const files = (await fs.readdir(directory)).filter(n => /^\d{3}-[a-z0-9-]+\.sql$/.test(n)).sort();
  const versions = files.map(n => n.slice(0, 3));
  if (new Set(versions).size !== files.length) throw new Error('Duplicate migration version');
  const db = await pool.getConnection();
  let locked = false;
  try {
    const [[lock]] = await db.execute("SELECT GET_LOCK('niuren-schema-migrations',30) AS acquired");
    if (Number(lock.acquired) !== 1) throw new Error('Migration lock unavailable');
    locked = true;
    await db.execute(`CREATE TABLE IF NOT EXISTS niuren_schema_migrations (
      version CHAR(3) CHARACTER SET ascii PRIMARY KEY, filename VARCHAR(200) NOT NULL,
      checksum CHAR(64) CHARACTER SET ascii NOT NULL, state ENUM('dirty','applied') NOT NULL,
      applied_at TIMESTAMP NULL) ENGINE=InnoDB`);
    const [applied] = await db.execute('SELECT version,filename,checksum,state FROM niuren_schema_migrations ORDER BY version');
    const inputs = await Promise.all(files.map(async filename => {
      const sql = await fs.readFile(path.join(directory, filename), 'utf8');
      return { filename, version: filename.slice(0, 3), sql, checksum: createHash('sha256').update(sql).digest('hex') };
    }));
    // Validate the entire ledger before executing any new SQL.
    for (const row of applied) {
      const input = inputs.find(i => i.version === row.version);
      if (!input || input.filename !== row.filename || input.checksum !== row.checksum || row.state !== 'applied') throw new Error('Migration ledger mismatch or dirty migration: ' + row.version);
    }
    for (const input of inputs) {
      if (applied.some(row => row.version === input.version)) continue;
      if (applied.some(row => row.version > input.version)) throw new Error('Out-of-order migration: ' + input.version);
      await db.execute("INSERT INTO niuren_schema_migrations (version,filename,checksum,state) VALUES (?,?,?,'dirty')", [input.version, input.filename, input.checksum]);
      // Files deliberately contain plain DDL only, without procedures or semicolons in literals.
      for (const statement of input.sql.replace(/^--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean)) await db.query(statement);
      await db.execute("UPDATE niuren_schema_migrations SET state='applied',applied_at=NOW() WHERE version=? AND state='dirty'", [input.version]);
    }
  } finally {
    try { if (locked) await db.execute("SELECT RELEASE_LOCK('niuren-schema-migrations')"); }
    finally { db.release(); }
  }
}
async function verifyMigrations(pool, directory = path.join(__dirname, 'niuren-migrations')) {
  const files = (await fs.readdir(directory)).filter(n => /^\d{3}-[a-z0-9-]+\.sql$/.test(n)).sort();
  if (new Set(files.map(n=>n.slice(0,3))).size !== files.length) throw new Error('Duplicate migration version');
  const [ledger] = await pool.execute('SELECT version,filename,checksum,state FROM niuren_schema_migrations ORDER BY version');
  if (ledger.length !== files.length) throw new Error('Worker schema is not current');
  for (const filename of files) {
    const row=ledger.find(r=>r.version===filename.slice(0,3));
    const checksum=createHash('sha256').update(await fs.readFile(path.join(directory,filename))).digest('hex');
    if (!row || row.filename!==filename || row.checksum!==checksum || row.state!=='applied') throw new Error('Worker migration ledger mismatch');
  }
}
module.exports = { migrate, verifyMigrations };
if (require.main === module) {
  const { pool } = require('./config/config');
  migrate(pool).catch(() => { console.error('社区数据库迁移失败，已停止。检查迁移账本与 schema 后再恢复。'); process.exitCode = 1; }).finally(() => pool.end());
}
