CREATE TABLE IF NOT EXISTS site_visitors (
  device_id_hash TEXT PRIMARY KEY CHECK (length(device_id_hash) = 64),
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS site_visitor_stats (
  singleton_id SMALLINT PRIMARY KEY CHECK (singleton_id = 1),
  visitor_count BIGINT NOT NULL DEFAULT 0 CHECK (visitor_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO site_visitor_stats (singleton_id, visitor_count)
VALUES (1, (SELECT COUNT(*) FROM site_visitors))
ON CONFLICT (singleton_id) DO NOTHING;
