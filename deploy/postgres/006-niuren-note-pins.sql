ALTER TABLE niuren_notes
  ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS niuren_notes_approved_pinned_recent_idx
  ON niuren_notes (pinned_at DESC NULLS LAST, created_at DESC, id DESC)
  WHERE status = 'approved';

CREATE INDEX IF NOT EXISTS niuren_notes_approved_pinned_likes_idx
  ON niuren_notes (pinned_at DESC NULLS LAST, like_count DESC, created_at DESC, id DESC)
  WHERE status = 'approved';
