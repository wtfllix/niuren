export type RoomStatus = "CREATING" | "ACTIVE" | "DELETING" | "DELETED";
export interface Room {
  id: string; guild_id: string; channel_id: string | null; owner_user_id: string;
  name: string; limit_amount: number; status: RoomStatus; empty_since: Date | null;
  created_at: Date; updated_at: Date; deleted_at: Date | null;
  creation_uncertain: boolean;
}
export type PendingAction = "INVITE_MEMBERS" | "REMOVE_MEMBERS" | "RENAME_ROOM";
export interface Pending {
  user_id: string; guild_id: string; channel_id: string; room_id: string;
  action: PendingAction; expires_at: Date; payload: Record<string, unknown>;
}
export interface CardContext {
  msg_id: string; guild_id: string; target_id: string; user_id: string | null;
  room_id: string | null; actions: string[]; expires_at: Date | null;
  delivery: "temporary" | "direct" | "channel" | "fixed";
}
export class RoomError extends Error {}
export function roomName(input: string, initial = false) {
  const clean = input.normalize("NFKC").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "").trim();
  if (!clean) throw new RoomError("❌ 牛棚名称不能为空。");
  const name = initial ? clean + "的牛棚" : clean.replace(/^🐮\s*/, "");
  if (!name.trim()) throw new RoomError("❌ 牛棚名称不能为空。");
  return "🐮 " + Array.from(name).slice(0, 40).join("");
}
