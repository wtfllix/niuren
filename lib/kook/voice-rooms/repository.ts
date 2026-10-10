import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { DatabaseRepository } from "../../database-locks.ts";
import type { CardContext, Pending, Room } from "./types.ts";
import { RoomError } from "./types.ts";
import type { KookConfig } from "../config.ts";

export interface RoomRepository {
  lock<T>(key: string, work: () => Promise<T>): Promise<T>;
  reserve(guild: string, owner: string, name: string, config: KookConfig, now: Date): Promise<Room>;
  get(id: string): Promise<Room | null>;
  owned(guild: string, owner: string): Promise<Room | null>;
  live(guild: string): Promise<Room[]>;
  save(room: Room): Promise<void>;
  members(room: string): Promise<string[]>;
  addMember(room: string, user: string, role: "OWNER" | "INVITED"): Promise<void>;
  removeMember(room: string, user: string): Promise<void>;
  finish(room: Room): Promise<void>;
  pending(guild: string, user: string): Promise<Pending | null>;
  setPending(pending: Pending): Promise<void>;
  clearPending(guild: string, user: string): Promise<void>;
  card(id: string): Promise<CardContext | null>;
  putCard(card: CardContext): Promise<void>;
  deleteCard(id: string): Promise<void>;
  expiredCards(now: Date): Promise<CardContext[]>;
  prune(now: Date): Promise<void>;
}
export class PgRoomRepository extends DatabaseRepository implements RoomRepository {
  constructor(pool: Pool) { super(pool,"kook"); }
  async reserve(guild: string, owner: string, name: string, config: KookConfig, now: Date) {
    const existingConnection = this.connection.getStore();
    const client = existingConnection ?? await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", ["kook:create:" + guild]);
      const existing = await client.query<Room>("SELECT * FROM kook_voice_rooms WHERE guild_id=$1 AND owner_user_id=$2 AND status<>'DELETED'", [guild, owner]);
      if (existing.rows[0]) { await client.query("COMMIT"); return existing.rows[0]; }
      const count = await client.query("SELECT COUNT(*)::int AS n FROM kook_voice_rooms WHERE guild_id=$1 AND status<>'DELETED'", [guild]);
      if (count.rows[0].n >= config.KOOK_VOICE_MAX_ACTIVE_ROOMS) throw new RoomError("🐮 今天牛棚有点挤\n私人牛棚数量暂时已经达到上限，等有空房自动释放后再试试吧。");
      const last = await client.query<{created_at: Date}>("SELECT created_at FROM kook_voice_rooms WHERE guild_id=$1 AND owner_user_id=$2 ORDER BY created_at DESC LIMIT 1", [guild, owner]);
      if (last.rows[0] && now.getTime() - last.rows[0].created_at.getTime() < config.KOOK_VOICE_CREATE_COOLDOWN_SECONDS * 1000)
        throw new RoomError("🐮 创建太快啦，请稍后再试。");
      const result = await client.query<Room>(
        "INSERT INTO kook_voice_rooms(id,guild_id,owner_user_id,name,limit_amount,status,created_at,updated_at) VALUES($1,$2,$3,$4,$5,'CREATING',$6,$6) RETURNING *",
        [randomUUID(), guild, owner, name, config.KOOK_VOICE_DEFAULT_LIMIT, now]);
      await client.query("COMMIT");
      return result.rows[0];
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { if (!existingConnection) client.release(); }
  }
  async get(id: string) { return (await this.db.query<Room>("SELECT * FROM kook_voice_rooms WHERE id=$1", [id])).rows[0] ?? null; }
  async owned(guild: string, owner: string) { return (await this.db.query<Room>("SELECT * FROM kook_voice_rooms WHERE guild_id=$1 AND owner_user_id=$2 AND status<>'DELETED'", [guild,owner])).rows[0] ?? null; }
  async live(guild: string) { return (await this.db.query<Room>("SELECT * FROM kook_voice_rooms WHERE guild_id=$1 AND status<>'DELETED'", [guild])).rows; }
  async save(r: Room) {
    await this.db.query("UPDATE kook_voice_rooms SET channel_id=$2,name=$3,limit_amount=$4,status=$5,empty_since=$6,updated_at=$7,deleted_at=$8,creation_uncertain=$9 WHERE id=$1",
      [r.id,r.channel_id,r.name,r.limit_amount,r.status,r.empty_since,r.updated_at,r.deleted_at,r.creation_uncertain]);
  }
  async members(room: string) { return (await this.db.query<{user_id: string}>("SELECT user_id FROM kook_voice_room_members WHERE room_id=$1",[room])).rows.map(r => r.user_id); }
  async addMember(room: string, user: string, role: "OWNER" | "INVITED") {
    await this.db.query("INSERT INTO kook_voice_room_members(id,room_id,user_id,role) VALUES($1,$2,$3,$4) ON CONFLICT(room_id,user_id) DO NOTHING",[randomUUID(),room,user,role]);
  }
  async removeMember(room: string,user: string) { await this.db.query("DELETE FROM kook_voice_room_members WHERE room_id=$1 AND user_id=$2",[room,user]); }
  async finish(r: Room) {
    const existingConnection = this.connection.getStore();
    const client = existingConnection ?? await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("UPDATE kook_voice_rooms SET status='DELETED',empty_since=NULL,deleted_at=$2,updated_at=$2 WHERE id=$1",[r.id,r.deleted_at]);
      await client.query("DELETE FROM kook_voice_room_members WHERE room_id=$1",[r.id]);
      await client.query("DELETE FROM kook_bot_pending_actions WHERE room_id=$1",[r.id]);
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { if (!existingConnection) client.release(); }
  }
  async pending(guild: string,user: string) { return (await this.db.query<Pending>("SELECT * FROM kook_bot_pending_actions WHERE guild_id=$1 AND user_id=$2",[guild,user])).rows[0] ?? null; }
  async setPending(p: Pending) {
    await this.db.query("INSERT INTO kook_bot_pending_actions(user_id,guild_id,channel_id,room_id,action,expires_at,payload) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(guild_id,user_id) DO UPDATE SET channel_id=EXCLUDED.channel_id,room_id=EXCLUDED.room_id,action=EXCLUDED.action,expires_at=EXCLUDED.expires_at,payload=EXCLUDED.payload",
      [p.user_id,p.guild_id,p.channel_id,p.room_id,p.action,p.expires_at,JSON.stringify(p.payload)]);
  }
  async clearPending(guild: string,user: string) { await this.db.query("DELETE FROM kook_bot_pending_actions WHERE guild_id=$1 AND user_id=$2",[guild,user]); }
  async card(id: string) { return (await this.db.query<CardContext>("SELECT * FROM kook_bot_cards WHERE msg_id=$1",[id])).rows[0] ?? null; }
  async putCard(c: CardContext) {
    await this.db.query("INSERT INTO kook_bot_cards(msg_id,guild_id,target_id,user_id,room_id,actions,expires_at,delivery) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(msg_id) DO UPDATE SET actions=EXCLUDED.actions,expires_at=EXCLUDED.expires_at",
      [c.msg_id,c.guild_id,c.target_id,c.user_id,c.room_id,JSON.stringify(c.actions),c.expires_at,c.delivery]);
  }
  async deleteCard(id: string) { await this.db.query("DELETE FROM kook_bot_cards WHERE msg_id=$1",[id]); }
  async expiredCards(now: Date) { return (await this.db.query<CardContext>("SELECT * FROM kook_bot_cards WHERE delivery='channel' AND expires_at<=$1",[now])).rows; }
  async prune(now: Date) {
    await this.db.query("DELETE FROM kook_bot_pending_actions WHERE expires_at<=$1",[now]);
    await this.db.query("DELETE FROM kook_bot_cards WHERE delivery IN ('direct','temporary') AND expires_at<=$1",[now]);
  }
}
