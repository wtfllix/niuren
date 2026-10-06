CREATE TABLE IF NOT EXISTS announcements (
  id UUID PRIMARY KEY,
  title TEXT NOT NULL CHECK (LENGTH(BTRIM(title)) BETWEEN 1 AND 120),
  content TEXT NOT NULL CHECK (LENGTH(BTRIM(content)) BETWEEN 1 AND 5000),
  image_url TEXT CHECK (
    image_url IS NULL OR (
      image_url ~ '^/images/announcements/[A-Za-z0-9][A-Za-z0-9._/-]*\.(avif|gif|jpe?g|png|webp)$'
      AND POSITION('..' IN image_url) = 0
      AND POSITION('//' IN image_url) = 0
    )
  ),
  image_alt TEXT CHECK (image_alt IS NULL OR LENGTH(BTRIM(image_alt)) BETWEEN 1 AND 300),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  audience TEXT NOT NULL DEFAULT 'authenticated' CHECK (audience IN ('all', 'anonymous', 'authenticated')),
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  require_acknowledgement BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS announcements_current_idx
  ON announcements (audience, is_active, starts_at, ends_at, created_at DESC);

CREATE TABLE IF NOT EXISTS announcement_acknowledgements (
  announcement_id UUID NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version > 0),
  acknowledged_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (announcement_id, user_id, version)
);

CREATE INDEX IF NOT EXISTS announcement_acknowledgements_user_idx
  ON announcement_acknowledgements (user_id, acknowledged_at DESC);
