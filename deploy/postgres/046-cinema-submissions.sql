BEGIN;

CREATE TABLE IF NOT EXISTS cinema_submissions (
  id UUID PRIMARY KEY,
  game_name TEXT NOT NULL CHECK (
    game_name = BTRIM(game_name)
    AND char_length(game_name) BETWEEN 1 AND 80
  ),
  platform TEXT NOT NULL DEFAULT 'bilibili' CHECK (platform IN ('bilibili')),
  external_id TEXT NOT NULL CHECK (
    external_id = BTRIM(external_id)
    AND char_length(external_id) BETWEEN 1 AND 64
    AND (platform <> 'bilibili' OR external_id ~ '^BV[0-9A-Za-z]{10}$')
  ),
  part INTEGER NOT NULL DEFAULT 1 CHECK (part BETWEEN 1 AND 10000),
  source_url TEXT NOT NULL CHECK (
    source_url ~ '^https://www\.bilibili\.com/video/BV[0-9A-Za-z]{10}/(\?p=[1-9][0-9]*)?$'
  ),
  submitter_hash TEXT NOT NULL CHECK (submitter_hash ~ '^[a-f0-9]{64}$'),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'rejected')),
  reviewed_by TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL)
    OR (status <> 'pending' AND reviewed_at IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS cinema_submissions_active_video_uidx
  ON cinema_submissions (platform, external_id, part)
  WHERE status IN ('pending', 'reviewed');

CREATE INDEX IF NOT EXISTS cinema_submissions_status_created_idx
  ON cinema_submissions (status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS cinema_submissions_submitter_created_idx
  ON cinema_submissions (submitter_hash, created_at DESC);

COMMIT;
