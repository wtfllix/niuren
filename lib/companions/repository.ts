import "server-only";
import type { PoolClient } from "pg";
import { DatabaseRepository } from "@/lib/database-locks";
import { AccountError, type AccountSession } from "@/lib/account-server";
import { lockInteractionWrite } from "@/lib/interaction-guard";
import { companionSafeInteger } from "@/lib/companion/accounting";
import { CompanionError, COMPANION_POINT_RULE_VERSION } from "@/lib/companion/config";
import { companionById, isForSale, readCatalog } from "./catalog";
import { DEFAULT_COMPANION_ID, type CompanionOwnership } from "./types";

export class CompanionStoreRepository extends DatabaseRepository {
  // Identical namespace/key for catalog edits and purchase/equip, across workers.
  catalogLock<T>(work: () => Promise<T>) { return this.lock("catalog", work); }
  private async write<T>(session: AccountSession, work: (client: PoolClient) => Promise<T>) {
    return this.transaction(async (client) => {
      await lockInteractionWrite(client);
      const valid = await client.query(`SELECT 1 FROM auth_users a JOIN auth_sessions s ON s."userId"=a.id
        WHERE a.id=$1 AND s.id=$2 AND NOT a.banned AND s."expiresAt">clock_timestamp()`, [session.user.id, session.session.id]);
      if (!valid.rowCount) throw new AccountError("登录已失效，请重新登录。", 401);
      await client.query("INSERT INTO user_companion_stats(user_id) VALUES($1) ON CONFLICT DO NOTHING", [session.user.id]);
      await client.query("SELECT user_id FROM user_companion_stats WHERE user_id=$1 FOR UPDATE", [session.user.id]);
      await client.query(`INSERT INTO user_companion_ownership(user_id,companion_id,acquisition_type,price_paid)
        VALUES($1,$2,'default',0) ON CONFLICT DO NOTHING`, [session.user.id, DEFAULT_COMPANION_ID]);
      return work(client);
    });
  }
  async userState(session: AccountSession) {
    return this.write(session, async (client) => {
      const stats = (await client.query<{ balance: string; selected: string }>(
        "SELECT available_points::text AS balance,selected_companion_id AS selected FROM user_companion_stats WHERE user_id=$1", [session.user.id])).rows[0];
      const rows = await client.query<{ companion_id: string; acquired_at: Date; acquisition_type: CompanionOwnership["acquisitionType"]; price_paid: string }>(
        "SELECT * FROM user_companion_ownership WHERE user_id=$1 ORDER BY acquired_at DESC,companion_id", [session.user.id]);
      return { balance: companionSafeInteger(stats.balance), selected: stats.selected, ownership: rows.rows.map((r) => ({
        companionId: r.companion_id, acquiredAt: r.acquired_at.toISOString(), acquisitionType: r.acquisition_type, pricePaid: companionSafeInteger(r.price_paid),
      })) };
    });
  }
  async purchase(session: AccountSession, companionId: string) {
    return this.catalogLock(() => this.write(session, async (client) => {
      const catalog = await readCatalog();
      const product = companionById(catalog, companionId);
      // Owned retries are idempotent even after a later archive/availability change.
      const owned = await client.query("SELECT 1 FROM user_companion_ownership WHERE user_id=$1 AND companion_id=$2", [session.user.id, companionId]);
      if (owned.rowCount) return { alreadyOwned: true };
      const now = (await client.query<{ now: Date }>("SELECT clock_timestamp() AS now")).rows[0].now;
      if (!product || !isForSale(product, now) || !catalog.categories.some((c) => c.id === product.category && c.enabled)) {
        throw new CompanionError("这个公仔暂不可购买。", 409, "COMPANION_NOT_FOR_SALE");
      }
      const balance = companionSafeInteger((await client.query<{ balance: string }>(
        "SELECT available_points::text AS balance FROM user_companion_stats WHERE user_id=$1", [session.user.id])).rows[0].balance);
      if (balance < product.price) throw new CompanionError("陪伴积分不足。", 409, "COMPANION_INSUFFICIENT_POINTS");
      const remaining = balance - product.price;
      await client.query("UPDATE user_companion_stats SET available_points=$2,updated_at=clock_timestamp() WHERE user_id=$1", [session.user.id, remaining]);
      // Existing ledger forbids zero amounts; free grants have ownership only.
      if (product.price > 0) await client.query(`INSERT INTO companion_points_ledger
        (user_id,amount,type,source,reference_id,rule_version,balance_after,metadata)
        VALUES($1,$2,'spend','companion_purchase',$3,$4,$5,$6::jsonb)`,
      [session.user.id, -product.price, product.id, COMPANION_POINT_RULE_VERSION, remaining,
        JSON.stringify({ companion_id: product.id, companion_name: product.name, price: product.price })]);
      await client.query(`INSERT INTO user_companion_ownership(user_id,companion_id,acquisition_type,price_paid)
        VALUES($1,$2,'purchase',$3)`, [session.user.id, product.id, product.price]);
      return { alreadyOwned: false };
    }));
  }
  async equip(session: AccountSession, companionId: string) {
    return this.catalogLock(() => this.write(session, async (client) => {
      const product = companionById(await readCatalog(), companionId);
      if (!product || product.status === "draft") throw new CompanionError("公仔不可用。", 404);
      const owned = await client.query("SELECT 1 FROM user_companion_ownership WHERE user_id=$1 AND companion_id=$2", [session.user.id, companionId]);
      if (!owned.rowCount) throw new CompanionError("请先拥有这个公仔。", 403, "COMPANION_NOT_OWNED");
      await client.query("UPDATE user_companion_stats SET selected_companion_id=$2,updated_at=clock_timestamp() WHERE user_id=$1", [session.user.id, companionId]);
    }));
  }
  async hasOwners(companionId: string) {
    return Boolean((await this.db.query("SELECT 1 FROM user_companion_ownership WHERE companion_id=$1 LIMIT 1", [companionId])).rowCount);
  }
  async purchaseRecords(page: number) {
    const result = await this.db.query<{ user_id: string; user_name: string; public_number: string; companion_id: string; price_paid: string; acquired_at: Date }>(
      `SELECT o.*,a.name AS user_name,a.public_number::text FROM user_companion_ownership o
       JOIN auth_users a ON a.id=o.user_id WHERE acquisition_type='purchase'
       ORDER BY acquired_at DESC,user_id,companion_id LIMIT 51 OFFSET $1`, [(page - 1) * 50]);
    return { records: result.rows.slice(0, 50).map((r) => ({ ...r, price_paid: companionSafeInteger(r.price_paid), acquired_at: r.acquired_at.toISOString() })), hasMore: result.rows.length > 50, page };
  }
}
