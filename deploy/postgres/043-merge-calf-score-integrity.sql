-- Additive upgrade of 042: retain every existing best, isolate rules, deduplicate retries.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('migration:043-merge-calf-score-integrity', 42));
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';

DO $$
BEGIN
  IF (SELECT pg_get_constraintdef(oid) FROM pg_constraint
      WHERE conrelid = 'merge_calf_scores'::regclass AND contype = 'p')
      IS DISTINCT FROM 'PRIMARY KEY (user_id, profile, rule_version)' THEN
    ALTER TABLE merge_calf_scores DROP CONSTRAINT merge_calf_scores_pkey;
    ALTER TABLE merge_calf_scores ADD CONSTRAINT merge_calf_scores_pkey PRIMARY KEY (user_id, profile, rule_version);
  END IF;
END $$;

ALTER TABLE merge_calf_scores ALTER COLUMN updated_at SET DEFAULT clock_timestamp();

CREATE INDEX IF NOT EXISTS merge_calf_scores_board_idx
  ON merge_calf_scores (profile, rule_version, score DESC, updated_at ASC, user_id ASC);

CREATE TABLE IF NOT EXISTS merge_calf_score_submissions (
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  run_id UUID NOT NULL,
  profile TEXT NOT NULL CHECK (profile IN ('A', 'B', 'C', 'D')),
  rule_version TEXT NOT NULL CHECK (char_length(rule_version) BETWEEN 1 AND 64),
  fingerprint TEXT NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
  result JSONB NOT NULL CHECK (jsonb_typeof(result) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, run_id)
);

CREATE INDEX IF NOT EXISTS merge_calf_submissions_account_time_idx
  ON merge_calf_score_submissions (user_id, created_at DESC);

INSERT INTO site_data_migrations (id) VALUES ('043-merge-calf-score-integrity') ON CONFLICT DO NOTHING;
COMMIT;
