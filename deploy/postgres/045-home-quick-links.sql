CREATE TABLE IF NOT EXISTS user_home_quick_links (
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  preset_id TEXT NOT NULL,
  slot SMALLINT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, preset_id),
  CONSTRAINT user_home_quick_links_user_slot_key UNIQUE (user_id, slot),
  CONSTRAINT user_home_quick_links_slot_check CHECK (slot BETWEEN 1 AND 3)
);
