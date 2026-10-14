BEGIN;
CREATE TABLE IF NOT EXISTS user_companion_ownership (
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  companion_id TEXT NOT NULL,
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  acquisition_type TEXT NOT NULL CHECK (acquisition_type IN ('default','purchase','admin')),
  price_paid BIGINT NOT NULL CHECK (price_paid >= 0),
  PRIMARY KEY (user_id, companion_id)
);
CREATE INDEX IF NOT EXISTS user_companion_purchases_idx
  ON user_companion_ownership(acquired_at DESC) WHERE acquisition_type='purchase';
-- No existing companion preferences table; reuse the per-user companion row.
ALTER TABLE user_companion_stats ADD COLUMN IF NOT EXISTS selected_companion_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE companion_points_ledger ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;
INSERT INTO user_companion_ownership(user_id,companion_id,acquisition_type,price_paid)
  SELECT id,'default','default',0 FROM auth_users ON CONFLICT DO NOTHING;
COMMIT;
