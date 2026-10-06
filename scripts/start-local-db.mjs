import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".local", "postgres");
const envPath = join(root, ".env.local");
const port = 55432;

async function ensureLocalEnv() {
  if (!existsSync(envPath)) {
    const template = await readFile(join(root, ".env.example"), "utf8");
    const password = randomBytes(24).toString("hex");
    const secret = () => randomBytes(32).toString("hex");
    const env = template
      .replace("NEXT_PUBLIC_SITE_URL=https://example.com", "NEXT_PUBLIC_SITE_URL=http://localhost:3000")
      .replace("POSTGRES_PASSWORD=replace-with-a-long-random-database-password", `POSTGRES_PASSWORD=${password}`)
      .replace("POSTGRES_PORT=5432", `POSTGRES_PORT=${port}`)
      .replace("DATABASE_URL=postgresql://niuren:replace-with-a-long-random-database-password@127.0.0.1:5432/niuren", `DATABASE_URL=postgresql://postgres:${password}@127.0.0.1:${port}/niuren`)
      .replace("RATING_COOKIE_SECRET=replace-with-at-least-32-random-characters", `RATING_COOKIE_SECRET=${secret()}`)
      .replace("BETTER_AUTH_SECRET=replace-with-an-independent-random-secret-at-least-32-characters", `BETTER_AUTH_SECRET=${secret()}`);
    await writeFile(envPath, env, { mode: 0o600, flag: "wx" });
    console.log("已创建 .env.local，开发服务需要重新启动才能读取它。");
  }

  process.loadEnvFile(envPath);
  const databaseUrl = new URL(process.env.DATABASE_URL ?? "");
  if (databaseUrl.hostname !== "127.0.0.1" || Number(databaseUrl.port) !== port || databaseUrl.pathname !== "/niuren" || databaseUrl.username !== "postgres") {
    throw new Error(`.env.local 的 DATABASE_URL 必须指向 127.0.0.1:${port}/niuren，用户为 postgres。`);
  }
  return decodeURIComponent(databaseUrl.password);
}

function localClient(database) {
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${database}`;
  return new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 2_000 });
}

async function serverRunning() {
  const client = localClient("postgres");
  try {
    await client.connect();
    await client.query("SELECT 1");
    return true;
  } catch (error) {
    if (error?.code === "ECONNREFUSED") return false;
    throw error;
  } finally {
    await client.end().catch(() => {});
  }
}

async function migrate() {
  const admin = localClient("postgres");
  await admin.connect();
  try {
    const database = await admin.query("SELECT 1 FROM pg_database WHERE datname = 'niuren'");
    if (database.rowCount === 0) await admin.query("CREATE DATABASE niuren");
  } finally {
    await admin.end();
  }

  const client = localClient("niuren");
  await client.connect();
  try {
    await client.query("CREATE TABLE IF NOT EXISTS local_dev_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
    const migrations = (await readdir(join(root, "deploy", "postgres"))).filter((name) => name.endsWith(".sql")).sort();
    for (const name of migrations) {
      const applied = await client.query("SELECT 1 FROM local_dev_migrations WHERE name = $1", [name]);
      if (applied.rowCount) continue;
      await client.query(await readFile(join(root, "deploy", "postgres", name), "utf8"));
      await client.query("INSERT INTO local_dev_migrations (name) VALUES ($1)", [name]);
      console.log(`已应用 ${name}`);
    }
    const result = await client.query("SELECT to_regclass('public.playoff_bracket_seeds') IS NOT NULL AND to_regclass('public.playoff_match_predictions') IS NOT NULL AND to_regclass('public.playoff_match_results') IS NOT NULL AS ready");
    if (!result.rows[0]?.ready) throw new Error("淘汰赛数据库结构未就绪。");
  } finally {
    await client.end();
  }
}

async function main() {
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  const password = await ensureLocalEnv();
  if (await serverRunning()) {
    await migrate();
    console.log(`本地 PostgreSQL 已在运行：127.0.0.1:${port}/niuren。`);
    return;
  }
  const postgres = new EmbeddedPostgres({
    databaseDir: dataDir,
    port,
    user: "postgres",
    password,
    persistent: true,
    postgresFlags: ["-c", "listen_addresses=127.0.0.1"],
    onLog: () => {},
    onError: (error) => console.error(error),
  });
  if (!existsSync(join(dataDir, "PG_VERSION"))) await postgres.initialise();
  await postgres.start();
  try {
    await migrate();
    console.log(`本地 PostgreSQL 已就绪：127.0.0.1:${port}/niuren。按 Ctrl+C 停止，数据会保留。`);
  } catch (error) {
    await postgres.stop();
    throw error;
  }
  const stop = async () => {
    await postgres.stop();
    process.exit(0);
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

main().catch((error) => {
  console.error(error instanceof Error ? error : new Error("本地 PostgreSQL 启动失败，请检查端口和数据库日志。"));
  process.exitCode = 1;
});
