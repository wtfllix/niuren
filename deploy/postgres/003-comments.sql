CREATE TABLE IF NOT EXISTS person_comments (
  id BIGSERIAL PRIMARY KEY,
  person_id TEXT NOT NULL,
  device_id_hash TEXT NOT NULL CHECK (length(device_id_hash) = 64),
  content TEXT NOT NULL CHECK (
    content = BTRIM(content)
    AND char_length(content) BETWEEN 2 AND 50
  ),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by TEXT
);

CREATE INDEX IF NOT EXISTS person_comments_public_idx
  ON person_comments (person_id, reviewed_at DESC, id DESC)
  WHERE status = 'approved';

CREATE INDEX IF NOT EXISTS person_comments_review_idx
  ON person_comments (status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS person_comments_device_created_idx
  ON person_comments (device_id_hash, created_at DESC);
