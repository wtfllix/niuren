BEGIN;

ALTER TABLE user_companion_stats
  ADD COLUMN IF NOT EXISTS presence_live_session_id UUID,
  ADD COLUMN IF NOT EXISTS presence_authority_observed_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS user_companion_live_sessions (
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  live_session_id UUID NOT NULL,
  room_id TEXT NOT NULL CHECK (room_id = '116864'),
  companion_seconds BIGINT NOT NULL DEFAULT 0 CHECK (companion_seconds >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, live_session_id)
);

COMMIT;
