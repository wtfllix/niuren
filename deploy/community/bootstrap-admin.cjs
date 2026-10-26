// SPDX-License-Identifier: AGPL-3.0-or-later
// First deployment only: input is private JSON on stdin, never CLI arguments.
const { createHash } = require('node:crypto');
const { pool } = require('./config/config');
async function main() {
  let text = '';
  for await (const chunk of process.stdin) {
    text += chunk;
    if (text.length > 4096) throw new Error('Invalid input');
  }
  const { username, password } = JSON.parse(text);
  if (typeof username !== 'string' || !/^[a-zA-Z0-9_-]{3,40}$/.test(username) || typeof password !== 'string' || password.length < 32 || password.length > 128) throw new Error('Invalid administrator input');
  const hash = createHash('sha256').update(password).digest('hex');
  const [result] = await pool.execute('INSERT IGNORE INTO admin (username, password) VALUES (?, ?)', [username, hash]);
  console.log(JSON.stringify({ administratorCreated: result.affectedRows === 1 }));
}
main().catch(() => { console.error('Administrator initialization failed.'); process.exitCode = 1; }).finally(() => pool.end());
