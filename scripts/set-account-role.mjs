import pg from "pg";
import { pathToFileURL } from "node:url";

// Runs only through trusted database access; no public role-changing endpoint.
export async function setAccountRole(client, identifier, role, actor) {
  if (!identifier || !["user", "admin"].includes(role) || !actor?.trim()) throw new Error("需要账号邮箱或 ID、user/admin 角色和审计操作人。");
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock(731126, 11)");
    const found = await client.query('SELECT id,email,role,banned,"emailVerified" FROM auth_users WHERE id=$1 OR email=LOWER($1) FOR UPDATE', [identifier.trim()]);
    if (found.rowCount !== 1) throw new Error("未找到唯一的已注册账号。");
    const user = found.rows[0];
    if (role === "admin" && (user.banned || !user.emailVerified)) throw new Error("只能授权给已验证邮箱且未封禁的账号。");
    if (user.role === "admin" && role === "user" && !user.banned && user.emailVerified) {
      const others = await client.query(`SELECT id FROM auth_users WHERE role='admin' AND NOT banned AND "emailVerified" AND id<>$1`, [user.id]);
      if (!others.rowCount) throw new Error("不能撤销最后一个可用管理员。");
    }
    if (user.role !== role) {
      await client.query('UPDATE auth_users SET role=$2,"updatedAt"=NOW() WHERE id=$1', [user.id, role]);
      await client.query("INSERT INTO auth_audit_events (action,user_id,actor,details) VALUES ('set-role',$1,$2,$3)", [user.id, actor, JSON.stringify({ from: user.role, to: role })]);
    }
    await client.query("COMMIT");
    return { id: user.id, role, changed: user.role !== role };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

async function main() {
  const [identifier, role, actor] = process.argv.slice(2);
  if (!process.env.DATABASE_URL) throw new Error("需要 DATABASE_URL。");
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : false });
  try {
    await client.connect();
    console.log(JSON.stringify(await setAccountRole(client, identifier, role, actor)));
  } finally { await client.end(); }
}
if (process.argv[1] === "-" || (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)) {
  main().catch(() => { console.error("角色修改失败：请检查参数、041 迁移、账号是否存在且已验证，以及是否为最后一个管理员。"); process.exitCode = 1; });
}
