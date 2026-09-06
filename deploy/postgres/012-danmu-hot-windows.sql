CREATE TABLE IF NOT EXISTS danmu_hot_window_counts (
  variant_id TEXT NOT NULL REFERENCES danmu_hot_variants(id) ON DELETE CASCADE,
  observed_date DATE NOT NULL,
  window_index INTEGER NOT NULL CHECK (window_index BETWEEN 0 AND 143),
  message_count INTEGER NOT NULL CHECK (message_count >= 0),
  source_rank INTEGER NOT NULL CHECK (source_rank BETWEEN 1 AND 50),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (variant_id, observed_date, window_index)
);
CREATE INDEX IF NOT EXISTS danmu_hot_window_date_idx
  ON danmu_hot_window_counts (observed_date, window_index);
