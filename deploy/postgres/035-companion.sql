BEGIN;

CREATE TABLE IF NOT EXISTS user_companion_stats (
  user_id TEXT PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
  total_companion_seconds BIGINT NOT NULL DEFAULT 0 CHECK (total_companion_seconds >= 0),
  point_remainder_seconds SMALLINT NOT NULL DEFAULT 0 CHECK (point_remainder_seconds BETWEEN 0 AND 59),
  lifetime_earned_points BIGINT NOT NULL DEFAULT 0 CHECK (lifetime_earned_points >= 0),
  available_points BIGINT NOT NULL DEFAULT 0 CHECK (available_points >= 0),
  presence_cursor_at TIMESTAMPTZ,
  presence_status TEXT CHECK (presence_status IS NULL OR presence_status IN ('live', 'offline', 'unknown')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((presence_cursor_at IS NULL) = (presence_status IS NULL))
);

CREATE TABLE IF NOT EXISTS user_companion_daily (
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  companion_date DATE NOT NULL,
  companion_seconds INTEGER NOT NULL DEFAULT 0 CHECK (companion_seconds BETWEEN 0 AND 86400),
  earned_points BIGINT NOT NULL DEFAULT 0 CHECK (earned_points >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, companion_date)
);
COMMENT ON COLUMN user_companion_daily.companion_date IS 'Asia/Shanghai business date';

CREATE TABLE IF NOT EXISTS companion_sessions (
  id UUID PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  room_id TEXT NOT NULL CHECK (room_id = '116864'),
  creation_key UUID NOT NULL,
  last_heartbeat_at TIMESTAMPTZ,
  last_heartbeat_seq BIGINT NOT NULL DEFAULT 0 CHECK (last_heartbeat_seq >= 0),
  ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, creation_key)
);

CREATE TABLE IF NOT EXISTS companion_points_ledger (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  amount BIGINT NOT NULL CHECK (amount <> 0),
  type TEXT NOT NULL CHECK (type IN ('earn', 'spend', 'adjustment')),
  source TEXT NOT NULL,
  reference_id TEXT NOT NULL,
  rule_version INTEGER NOT NULL CHECK (rule_version > 0),
  balance_after BIGINT NOT NULL CHECK (balance_after >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, source, reference_id)
);
CREATE INDEX IF NOT EXISTS companion_points_ledger_user_created_idx
  ON companion_points_ledger (user_id, created_at DESC, id DESC);
-- Business operations append entries; account deletion intentionally cascades.

COMMIT;
