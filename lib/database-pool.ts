// Shared by Next server code and the standalone KOOK worker.
import { Pool } from "pg";

declare global {
  var niurenDatabasePool: Pool | undefined;
}

export function databaseConfigured() {
  return Boolean(process.env.DATABASE_URL);
}

export function getDatabasePool() {
  if (!databaseConfigured()) return null;
  if (!global.niurenDatabasePool) {
    global.niurenDatabasePool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined,
    });
  }
  return global.niurenDatabasePool;
}
