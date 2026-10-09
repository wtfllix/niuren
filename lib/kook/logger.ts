type Fields = { guild_id?: string; room_id?: string; channel_id?: string; user_id?: string;
  action?: string; path?: string; code?: number; status?: number; attempt?: number; sn?: number;
  msg_id?: string; delivery?: string };
// Explicit field allowlist: no errors, payloads, URLs, headers, tokens or user text.
export function log(event: string, fields: Fields = {}) {
  const allowed = ["guild_id", "room_id", "channel_id", "user_id", "action", "path", "code", "status", "attempt", "sn", "msg_id", "delivery"];
  console.log(JSON.stringify({ time: new Date().toISOString(), event,
    ...Object.fromEntries(Object.entries(fields).filter(([k]) => allowed.includes(k))) }));
}
