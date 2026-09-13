CREATE TABLE IF NOT EXISTS auth_user_avatars (
  user_id TEXT PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
  version TEXT NOT NULL UNIQUE CHECK (version ~ '^[a-f0-9]{32}$'),
  mime_type TEXT NOT NULL CHECK (mime_type = 'image/webp'),
  image_data BYTEA NOT NULL CHECK (OCTET_LENGTH(image_data) BETWEEN 1 AND 1048576),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE auth_audit_events DROP CONSTRAINT IF EXISTS auth_audit_events_action_check;
ALTER TABLE auth_audit_events ADD CONSTRAINT auth_audit_events_action_check
  CHECK (action IN ('merge', 'ban', 'unban', 'delete-content', 'delete-account', 'avatar-update'));
