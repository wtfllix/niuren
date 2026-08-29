CREATE TABLE IF NOT EXISTS event_ratings (
  event_id TEXT NOT NULL,
  device_id_hash TEXT NOT NULL,
  score SMALLINT NOT NULL CHECK (score BETWEEN 1 AND 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (event_id, device_id_hash)
);

CREATE INDEX IF NOT EXISTS event_ratings_event_updated_idx
  ON event_ratings (event_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS event_rating_aggregates (
  event_id TEXT PRIMARY KEY,
  rating_count INTEGER NOT NULL DEFAULT 0 CHECK (rating_count >= 0),
  rating_sum INTEGER NOT NULL DEFAULT 0 CHECK (rating_sum >= 0),
  star_1 INTEGER NOT NULL DEFAULT 0 CHECK (star_1 >= 0),
  star_2 INTEGER NOT NULL DEFAULT 0 CHECK (star_2 >= 0),
  star_3 INTEGER NOT NULL DEFAULT 0 CHECK (star_3 >= 0),
  star_4 INTEGER NOT NULL DEFAULT 0 CHECK (star_4 >= 0),
  star_5 INTEGER NOT NULL DEFAULT 0 CHECK (star_5 >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Copy the existing person ratings to their corresponding timeline events.
-- Person ratings remain untouched. Re-running this migration is idempotent.
WITH rating_map (person_id, event_id) AS (
  VALUES
    ('person_demo_001', 'event_demo_001'),
    ('person_demo_002', 'event_demo_002'),
    ('person_demo_004', 'event_demo_004'),
    ('person_demo_003', 'event_demo_003'),
    ('person_demo_006', 'event_demo_006'),
    ('person_demo_006', 'event_mtenvyxk')
)
INSERT INTO event_ratings (
  event_id, device_id_hash, score, created_at, updated_at
)
SELECT
  rating_map.event_id,
  rating.device_id_hash,
  rating.score,
  rating.created_at,
  rating.updated_at
FROM ratings AS rating
JOIN rating_map ON rating_map.person_id = rating.person_id
ON CONFLICT (event_id, device_id_hash) DO NOTHING;

INSERT INTO event_rating_aggregates (
  event_id, rating_count, rating_sum, star_1, star_2, star_3, star_4, star_5, updated_at
)
SELECT
  event_id,
  COUNT(*)::integer,
  COALESCE(SUM(score), 0)::integer,
  COUNT(*) FILTER (WHERE score = 1)::integer,
  COUNT(*) FILTER (WHERE score = 2)::integer,
  COUNT(*) FILTER (WHERE score = 3)::integer,
  COUNT(*) FILTER (WHERE score = 4)::integer,
  COUNT(*) FILTER (WHERE score = 5)::integer,
  NOW()
FROM event_ratings
GROUP BY event_id
ON CONFLICT (event_id) DO UPDATE SET
  rating_count = EXCLUDED.rating_count,
  rating_sum = EXCLUDED.rating_sum,
  star_1 = EXCLUDED.star_1,
  star_2 = EXCLUDED.star_2,
  star_3 = EXCLUDED.star_3,
  star_4 = EXCLUDED.star_4,
  star_5 = EXCLUDED.star_5,
  updated_at = NOW();
