ALTER TABLE user_checkins
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_checkins_source_check' AND conrelid = 'user_checkins'::regclass) THEN
    ALTER TABLE user_checkins ADD CONSTRAINT user_checkins_source_check CHECK (source IN ('manual', 'live'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS account_live_checkin_tokens (
  user_id TEXT PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
