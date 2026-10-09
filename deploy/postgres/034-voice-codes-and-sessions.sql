BEGIN;
CREATE TABLE IF NOT EXISTS voice_codes (
  code TEXT PRIMARY KEY CHECK (code ~ '^[0-9]+$'),
  type TEXT NOT NULL CHECK (type IN ('TEMPORARY','FIXED','RESERVED')),
  status TEXT NOT NULL CHECK (status IN ('AVAILABLE','ALLOCATED','RESERVED')),
  owner_user_id TEXT REFERENCES auth_users(id) ON DELETE SET NULL,
  anonymous_owner_hash TEXT,
  manage_token_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ,
  CHECK (manage_token_hash IS NULL OR manage_token_hash ~ '^[a-f0-9]{64}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS voice_one_fixed_per_user ON voice_codes(owner_user_id)
  WHERE owner_user_id IS NOT NULL AND type IN ('FIXED','RESERVED');
CREATE UNIQUE INDEX IF NOT EXISTS voice_one_temporary_per_browser ON voice_codes(anonymous_owner_hash)
  WHERE type='TEMPORARY' AND status='ALLOCATED';
CREATE UNIQUE INDEX IF NOT EXISTS voice_one_temporary_per_capability ON voice_codes(manage_token_hash)
  WHERE type='TEMPORARY' AND status='ALLOCATED';
INSERT INTO voice_codes(code,type,status)
  SELECT n::TEXT,'TEMPORARY','AVAILABLE' FROM generate_series(100,999) n
  ON CONFLICT(code) DO NOTHING;
CREATE TABLE IF NOT EXISTS voice_sessions (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL REFERENCES voice_codes(code),
  guild_id TEXT NOT NULL,
  kook_channel_id TEXT UNIQUE,
  kook_invite_url TEXT,
  kook_invite_code TEXT,
  status TEXT NOT NULL CHECK (status IN ('CREATING','ACTIVE','CLOSING','CLOSED')),
  name TEXT NOT NULL,
  limit_amount INTEGER NOT NULL CHECK (limit_amount BETWEEN 2 AND 99),
  member_count INTEGER NOT NULL DEFAULT 0 CHECK (member_count>=0),
  empty_since TIMESTAMPTZ,
  first_joined_at TIMESTAMPTZ,
  creation_uncertain BOOLEAN NOT NULL DEFAULT FALSE,
  invite_validated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS voice_one_live_session_per_code ON voice_sessions(code) WHERE status<>'CLOSED';
CREATE INDEX IF NOT EXISTS voice_sessions_worker ON voice_sessions(guild_id,status);
CREATE TABLE IF NOT EXISTS voice_worker_sessions (
  guild_id TEXT PRIMARY KEY,
  session_id TEXT,
  sn BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS voice_worker_events (
  event_id TEXT PRIMARY KEY,
  voice_session_id UUID NOT NULL REFERENCES voice_sessions(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS voice_request_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS voice_admin_audit (
  id UUID PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  code TEXT NOT NULL,
  target_user_id TEXT,
  before_state JSONB NOT NULL DEFAULT '{}',
  after_state JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
COMMIT;
