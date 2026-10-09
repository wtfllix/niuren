import { AsyncLocalStorage } from "node:async_hooks";
import type { Pool,PoolClient } from "pg";

// Reuse the acquired connection for work under a session advisory lock.
// Waiting callers must not exhaust the pool needed by the lock holder.
export class DatabaseRepository {
  protected readonly connection = new AsyncLocalStorage<PoolClient>();
  constructor(public readonly pool: Pool,private readonly namespace: string) {}
  protected get db() { return this.connection.getStore() ?? this.pool; }
  async lock<T>(key: string,work: () => Promise<T>): Promise<T> {
    const inherited = this.connection.getStore();
    const client = inherited ?? await this.pool.connect();
    let locked = false;
    let destroyed = false;
    try {
      await client.query("SELECT pg_advisory_lock(hashtextextended($1,0))",[this.namespace+":"+key]);
      locked = true;
      return await this.connection.run(client,work);
    } finally {
      if (locked) {
        try { await client.query("SELECT pg_advisory_unlock(hashtextextended($1,0))",[this.namespace+":"+key]); }
        catch { if (!inherited) {client.release(true);destroyed = true;} }
      }
      if (!inherited && !destroyed) client.release();
    }
  }
  protected async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const inherited = this.connection.getStore();
    const client = inherited ?? await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) { await client.query("ROLLBACK");throw error; }
    finally { if (!inherited) client.release(); }
  }
}
