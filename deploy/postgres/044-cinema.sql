-- Niu Cinema V1: game categories and external livestream clip index.
-- Safe to run on fresh databases and idempotently on existing databases.
BEGIN;

CREATE TABLE IF NOT EXISTS cinema_games (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL CHECK (
    name = BTRIM(name)
    AND char_length(name) BETWEEN 1 AND 80
  ),
  slug TEXT NOT NULL UNIQUE CHECK (
    slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
    AND char_length(slug) BETWEEN 1 AND 64
  ),
  cover_url TEXT CHECK (
    cover_url IS NULL
    OR cover_url ~ '^/api/cinema-covers/[a-f0-9]{64}\.webp$'
  ),
  description TEXT CHECK (
    description IS NULL
    OR (
      description = BTRIM(description)
      AND char_length(description) BETWEEN 1 AND 500
    )
  ),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_visible BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS cinema_games_visible_sort_idx
  ON cinema_games (is_visible, sort_order ASC, created_at DESC, id ASC);

CREATE TABLE IF NOT EXISTS cinema_clips (
  id UUID PRIMARY KEY,
  game_id UUID NOT NULL REFERENCES cinema_games(id) ON DELETE RESTRICT,
  title TEXT NOT NULL CHECK (
    title = BTRIM(title)
    AND char_length(title) BETWEEN 1 AND 160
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
  cover_url TEXT CHECK (
    cover_url IS NULL
    OR cover_url ~ '^/api/cinema-covers/[a-f0-9]{64}\.webp$'
  ),
  author TEXT NOT NULL DEFAULT '' CHECK (
    author = BTRIM(author)
    AND char_length(author) <= 80
  ),
  duration_seconds INTEGER CHECK (
    duration_seconds IS NULL
    OR (duration_seconds > 0 AND duration_seconds <= 864000)
  ),
  live_date DATE,
  source_published_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  description TEXT CHECK (
    description IS NULL
    OR (
      description = BTRIM(description)
      AND char_length(description) BETWEEN 1 AND 500
    )
  ),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'hidden')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (status <> 'published' OR published_at IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS cinema_clips_platform_ext_part_uidx
  ON cinema_clips (platform, external_id, part);

CREATE INDEX IF NOT EXISTS cinema_clips_game_id_idx
  ON cinema_clips (game_id);

CREATE INDEX IF NOT EXISTS cinema_clips_game_status_pub_idx
  ON cinema_clips (game_id, status, published_at DESC, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS cinema_clips_status_pub_idx
  ON cinema_clips (status, published_at DESC, created_at DESC, id DESC);

COMMIT;
