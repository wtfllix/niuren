CREATE TABLE IF NOT EXISTS ratings (
  person_id TEXT NOT NULL,
  device_id_hash TEXT NOT NULL,
  score SMALLINT NOT NULL CHECK (score BETWEEN 1 AND 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (person_id, device_id_hash)
);

CREATE INDEX IF NOT EXISTS ratings_person_updated_idx
  ON ratings (person_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS rating_aggregates (
  person_id TEXT PRIMARY KEY,
  rating_count INTEGER NOT NULL DEFAULT 0 CHECK (rating_count >= 0),
  rating_sum INTEGER NOT NULL DEFAULT 0 CHECK (rating_sum >= 0),
  star_1 INTEGER NOT NULL DEFAULT 0 CHECK (star_1 >= 0),
  star_2 INTEGER NOT NULL DEFAULT 0 CHECK (star_2 >= 0),
  star_3 INTEGER NOT NULL DEFAULT 0 CHECK (star_3 >= 0),
  star_4 INTEGER NOT NULL DEFAULT 0 CHECK (star_4 >= 0),
  star_5 INTEGER NOT NULL DEFAULT 0 CHECK (star_5 >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
