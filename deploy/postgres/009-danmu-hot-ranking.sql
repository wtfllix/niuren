CREATE TABLE IF NOT EXISTS danmu_hot_items (
  id TEXT PRIMARY KEY CHECK (id ~ '^[a-f0-9]{64}$'),
  display_content TEXT NOT NULL CHECK (
    display_content = BTRIM(display_content)
    AND char_length(display_content) BETWEEN 1 AND 1000
  ),
  status TEXT NOT NULL DEFAULT 'pending'
    CONSTRAINT danmu_hot_items_status_valid CHECK (status IN ('pending', 'published', 'ignored')),
  first_seen_date DATE NOT NULL,
  last_seen_date DATE NOT NULL,
  like_count INTEGER NOT NULL DEFAULT 0 CHECK (like_count >= 0),
  favorite_count INTEGER NOT NULL DEFAULT 0 CHECK (favorite_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by TEXT
);

CREATE TABLE IF NOT EXISTS danmu_hot_variants (
  id TEXT PRIMARY KEY CHECK (id ~ '^[a-f0-9]{64}$'),
  item_id TEXT NOT NULL REFERENCES danmu_hot_items(id) ON DELETE CASCADE,
  content TEXT NOT NULL CHECK (
    content = BTRIM(content)
    AND char_length(content) BETWEEN 1 AND 1000
  ),
  normalized_content TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS danmu_hot_daily_counts (
  variant_id TEXT NOT NULL REFERENCES danmu_hot_variants(id) ON DELETE CASCADE,
  observed_date DATE NOT NULL,
  message_count INTEGER NOT NULL CHECK (message_count >= 0),
  source_rank INTEGER NOT NULL CHECK (source_rank BETWEEN 1 AND 100),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (variant_id, observed_date)
);

CREATE TABLE IF NOT EXISTS danmu_hot_likes (
  item_id TEXT NOT NULL REFERENCES danmu_hot_items(id) ON DELETE CASCADE,
  device_id_hash TEXT NOT NULL CHECK (length(device_id_hash) = 64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (item_id, device_id_hash)
);

CREATE TABLE IF NOT EXISTS danmu_hot_favorites (
  item_id TEXT NOT NULL REFERENCES danmu_hot_items(id) ON DELETE CASCADE,
  device_id_hash TEXT NOT NULL CHECK (length(device_id_hash) = 64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (item_id, device_id_hash)
);

CREATE INDEX IF NOT EXISTS danmu_hot_items_status_seen_idx
  ON danmu_hot_items (status, last_seen_date DESC, id);
CREATE INDEX IF NOT EXISTS danmu_hot_variants_item_idx
  ON danmu_hot_variants (item_id);
CREATE INDEX IF NOT EXISTS danmu_hot_daily_date_count_idx
  ON danmu_hot_daily_counts (observed_date DESC, message_count DESC);
CREATE INDEX IF NOT EXISTS danmu_hot_likes_device_idx
  ON danmu_hot_likes (device_id_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS danmu_hot_favorites_device_idx
  ON danmu_hot_favorites (device_id_hash, created_at DESC);
