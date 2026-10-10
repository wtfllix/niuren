// Dedicated localhost-only test cluster. Never reads the website DATABASE_URL.
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir,readFile,writeFile } from "node:fs/promises";
import { resolve,join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
const root = resolve(import.meta.dirname,"..");
const envPath = join(root,".env.kook.local");
const dataDir = join(root,".local","kook-test-postgres");
const port = 55433;
let env = await readFile(envPath,"utf8");
process.loadEnvFile(envPath);
if (!process.env.DATABASE_URL) {
  const password = randomBytes(24).toString("hex");
  const database = "postgresql://postgres:" + password + "@127.0.0.1:" + port + "/postgres";
  env += "\nDATABASE_URL=" + database + "\n";
  await writeFile(envPath,env,{mode: 0o600});
  process.env.DATABASE_URL = database;
}
const url = new URL(process.env.DATABASE_URL);
if (url.hostname !== "127.0.0.1" || Number(url.port) !== port || url.username !== "postgres"
  || url.pathname !== "/postgres" || process.env.DATABASE_SSL === "true") {
  throw new Error("KOOK test DB must be the dedicated localhost:55433/postgres cluster");
}
const connect = () => new pg.Client({connectionString: url.href,connectionTimeoutMillis: 2000});
async function running() {
  const client = connect();
  try { await client.connect();await client.query("SELECT 1");return true; }
  catch (error) { if (error.code === "ECONNREFUSED") return false;throw new Error("Test database connection failed"); }
  finally { await client.end(); }
}
await mkdir(dataDir,{recursive: true,mode: 0o700});
let postgres;
if (!await running()) {
  postgres = new EmbeddedPostgres({databaseDir: dataDir,port,user: "postgres",
    password: decodeURIComponent(url.password),persistent: true,
    postgresFlags: ["-c","listen_addresses=127.0.0.1"],onLog: () => {},onError: () => {}});
  if (!existsSync(join(dataDir,"PG_VERSION"))) await postgres.initialise();
  await postgres.start();
}
const client = connect();
try {
  await client.connect();
  // Only this feature's migration, only in the dedicated test cluster.
  await client.query(await readFile(join(root,"deploy/postgres/033-kook-private-voice-rooms.sql"),"utf8"));
  console.log("KOOK isolated test database ready on localhost:55433; only migration 033 applied.");
} catch {
  await postgres?.stop();
  throw new Error("KOOK test database migration failed");
} finally { await client.end(); }
if (postgres) {
  const stop = async () => { await postgres.stop();process.exit(0); };
  process.once("SIGINT",stop);process.once("SIGTERM",stop);
}
