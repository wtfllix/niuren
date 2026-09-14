-- NULL preserves existing accounts until they save a generated NIU address.
ALTER TABLE auth_users
  ADD COLUMN IF NOT EXISTS niu_address TEXT NULL;

COMMENT ON COLUMN auth_users.niu_address IS
  'NIU residence address shown on the account passport; selected from the application residence list.';
