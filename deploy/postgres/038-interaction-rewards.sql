BEGIN;

-- New submission evidence only. Do not infer provenance from existing ownership.
CREATE TABLE IF NOT EXISTS interaction_reward_submissions (
  id BIGSERIAL PRIMARY KEY,
  source TEXT NOT NULL CHECK (source IN ('event_rating','event_comment')),
  event_id TEXT NOT NULL,
  record_key TEXT NOT NULL,
  identity_hash TEXT NOT NULL,
  actor_kind TEXT NOT NULL CHECK (actor_kind IN ('account','anonymous','unverified')),
  user_id TEXT REFERENCES auth_users(id) ON DELETE SET NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS interaction_reward_submissions_target_idx
  ON interaction_reward_submissions(source,event_id,record_key);

CREATE TABLE IF NOT EXISTS point_reward_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  backfill_run_id UUID NOT NULL,
  amount BIGINT NOT NULL CHECK (amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  read_at TIMESTAMPTZ,
  UNIQUE(user_id,backfill_run_id)
);
CREATE INDEX IF NOT EXISTS point_reward_notifications_unread_idx
  ON point_reward_notifications(user_id,created_at,id) WHERE read_at IS NULL;

-- This migration creates structures only; no rewards or historical notices.
COMMIT;
