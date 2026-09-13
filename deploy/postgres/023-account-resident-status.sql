-- NULL keeps the user's displayed status in automatic highest-unlocked mode.
ALTER TABLE auth_users
  ADD COLUMN IF NOT EXISTS selected_resident_status_id TEXT NULL;

COMMENT ON COLUMN auth_users.selected_resident_status_id IS
  'Explicitly selected resident status ID; NULL means display the highest status unlocked by cumulative check-ins.';
