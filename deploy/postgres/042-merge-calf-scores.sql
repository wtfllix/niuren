-- One row per account: its personal best run plus how many runs were ever submitted.
-- Runs are validated in lib/merge-calf/core/score.ts before they reach this table.
BEGIN;

CREATE TABLE IF NOT EXISTS merge_calf_scores (
  user_id TEXT PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
  score INTEGER NOT NULL CHECK (score > 0 AND score <= 1000000),
  highest_level SMALLINT NOT NULL CHECK (highest_level BETWEEN 1 AND 11),
  frames INTEGER NOT NULL CHECK (frames BETWEEN 0 AND 1296000),
  merges INTEGER[] NOT NULL CHECK (array_length(merges, 1) = 12),
  clear_gain INTEGER NOT NULL DEFAULT 0 CHECK (clear_gain BETWEEN 0 AND 100000),
  spent INTEGER NOT NULL DEFAULT 0 CHECK (spent IN (0, 50, 150, 300)),
  seed TEXT NOT NULL CHECK (char_length(seed) BETWEEN 1 AND 128),
  profile TEXT NOT NULL CHECK (profile IN ('A', 'B', 'C', 'D')),
  rule_version TEXT NOT NULL CHECK (char_length(rule_version) BETWEEN 1 AND 64),
  plays INTEGER NOT NULL DEFAULT 1 CHECK (plays >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS merge_calf_scores_rank_idx
  ON merge_calf_scores (profile, score DESC, updated_at ASC);

COMMIT;
