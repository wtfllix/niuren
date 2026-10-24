-- Existing and newly registered accounts remain ordinary users until explicitly assigned.
ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user'
  CONSTRAINT auth_users_role_check CHECK (role IN ('user', 'admin'));
ALTER TABLE auth_audit_events DROP CONSTRAINT IF EXISTS auth_audit_events_action_check;
ALTER TABLE auth_audit_events ADD CONSTRAINT auth_audit_events_action_check
  CHECK (action IN ('merge', 'ban', 'unban', 'delete-content', 'delete-account', 'avatar-update', 'set-role'));
