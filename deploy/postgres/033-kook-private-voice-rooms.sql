BEGIN;
CREATE TABLE IF NOT EXISTS kook_voice_rooms (
  id UUID PRIMARY KEY,
  guild_id TEXT NOT NULL,
  channel_id TEXT UNIQUE,
  owner_user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  limit_amount INTEGER NOT NULL CHECK (limit_amount BETWEEN 2 AND 99),
  status TEXT NOT NULL CHECK (status IN ('CREATING','ACTIVE','DELETING','DELETED')),
  empty_since TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  creation_uncertain BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE UNIQUE INDEX IF NOT EXISTS kook_one_live_room_per_owner
  ON kook_voice_rooms(guild_id, owner_user_id) WHERE status <> 'DELETED';
CREATE INDEX IF NOT EXISTS kook_room_scan ON kook_voice_rooms(guild_id, status);
CREATE INDEX IF NOT EXISTS kook_room_cooldown ON kook_voice_rooms(guild_id, owner_user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS kook_voice_room_members (
  id UUID PRIMARY KEY,
  room_id UUID NOT NULL REFERENCES kook_voice_rooms(id),
  user_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('OWNER','INVITED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(room_id,user_id)
);
CREATE TABLE IF NOT EXISTS kook_bot_pending_actions (
  user_id TEXT NOT NULL,
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  room_id UUID NOT NULL REFERENCES kook_voice_rooms(id),
  action TEXT NOT NULL CHECK (action IN ('INVITE_MEMBERS','REMOVE_MEMBERS','RENAME_ROOM')),
  expires_at TIMESTAMPTZ NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}',
  PRIMARY KEY(guild_id,user_id)
);
CREATE TABLE IF NOT EXISTS kook_bot_cards (
  msg_id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  user_id TEXT,
  room_id UUID REFERENCES kook_voice_rooms(id),
  actions JSONB NOT NULL,
  expires_at TIMESTAMPTZ,
  delivery TEXT NOT NULL CHECK (delivery IN ('temporary','direct','channel','fixed'))
);
CREATE TABLE IF NOT EXISTS kook_bot_entries (
  guild_id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  msg_id TEXT NOT NULL,
  pinned BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE TABLE IF NOT EXISTS kook_bot_sessions (
  guild_id TEXT PRIMARY KEY,
  session_id TEXT,
  sn BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
COMMIT;
