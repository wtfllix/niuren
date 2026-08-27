ALTER TABLE niuren_notes
  ADD COLUMN IF NOT EXISTS like_count INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS niuren_note_likes (
  note_id BIGINT NOT NULL REFERENCES niuren_notes(id) ON DELETE CASCADE,
  device_id_hash TEXT NOT NULL CHECK (length(device_id_hash) = 64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (note_id, device_id_hash)
);

CREATE INDEX IF NOT EXISTS niuren_notes_approved_likes_idx
  ON niuren_notes (like_count DESC, created_at DESC, id DESC)
  WHERE status = 'approved';
