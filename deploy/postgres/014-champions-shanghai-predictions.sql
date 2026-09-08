CREATE TABLE IF NOT EXISTS tournaments (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  prediction_lock_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  updated_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_at > start_at)
);

CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  short_name TEXT NOT NULL UNIQUE,
  logo_path TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tournament_groups (
  id TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  display_order SMALLINT NOT NULL CHECK (display_order BETWEEN 1 AND 32),
  UNIQUE (id, tournament_id),
  UNIQUE (tournament_id, name),
  UNIQUE (tournament_id, display_order)
);

CREATE TABLE IF NOT EXISTS tournament_group_teams (
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL,
  team_id TEXT NOT NULL REFERENCES teams(id),
  display_order SMALLINT NOT NULL CHECK (display_order BETWEEN 1 AND 16),
  PRIMARY KEY (group_id, team_id),
  UNIQUE (group_id, display_order),
  UNIQUE (tournament_id, team_id),
  FOREIGN KEY (group_id, tournament_id) REFERENCES tournament_groups(id, tournament_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tournament_matches (
  id TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK (CHAR_LENGTH(stage) BETWEEN 1 AND 40),
  starts_at TIMESTAMPTZ NOT NULL,
  team_a_id TEXT REFERENCES teams(id),
  team_b_id TEXT REFERENCES teams(id),
  best_of SMALLINT NOT NULL DEFAULT 3 CHECK (best_of IN (1, 3, 5)),
  display_order SMALLINT NOT NULL CHECK (display_order BETWEEN 1 AND 128),
  updated_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (team_a_id IS NULL OR team_b_id IS NULL OR team_a_id <> team_b_id),
  UNIQUE (tournament_id, display_order)
);
CREATE INDEX IF NOT EXISTS tournament_matches_tournament_time_idx ON tournament_matches (tournament_id, starts_at, display_order);

CREATE TABLE IF NOT EXISTS group_predictions (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL,
  undefeated_team_id TEXT NOT NULL,
  qualified_team_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, tournament_id, group_id),
  CHECK (undefeated_team_id <> qualified_team_id),
  FOREIGN KEY (group_id, tournament_id) REFERENCES tournament_groups(id, tournament_id) ON DELETE CASCADE,
  FOREIGN KEY (group_id, undefeated_team_id) REFERENCES tournament_group_teams(group_id, team_id),
  FOREIGN KEY (group_id, qualified_team_id) REFERENCES tournament_group_teams(group_id, team_id)
);
CREATE INDEX IF NOT EXISTS group_predictions_tournament_user_idx ON group_predictions (tournament_id, user_id);
CREATE INDEX IF NOT EXISTS group_predictions_group_idx ON group_predictions (group_id);

CREATE TABLE IF NOT EXISTS group_results (
  group_id TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL,
  undefeated_qualified_team_id TEXT NOT NULL,
  second_qualified_team_id TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (undefeated_qualified_team_id <> second_qualified_team_id),
  FOREIGN KEY (group_id, tournament_id) REFERENCES tournament_groups(id, tournament_id) ON DELETE CASCADE,
  FOREIGN KEY (group_id, undefeated_qualified_team_id) REFERENCES tournament_group_teams(group_id, team_id),
  FOREIGN KEY (group_id, second_qualified_team_id) REFERENCES tournament_group_teams(group_id, team_id)
);

INSERT INTO tournaments (id, slug, name, start_at, end_at)
VALUES ('champions-shanghai-2026', 'shanghai-2026', '2026 无畏契约上海冠军赛', '2026-09-24 00:00:00+08', '2026-10-19 00:00:00+08')
ON CONFLICT (id) DO NOTHING;

-- Qualified teams published by VALORANT Esports on the Champions Shanghai overview.
INSERT INTO teams (id, name, short_name, logo_path) VALUES
  ('nrg', 'NRG', 'NRG', '/images/shanghai-2026/teams/nrg.png'),
  ('g2', 'G2 Esports', 'G2', '/images/shanghai-2026/teams/g2.png'),
  ('loud', 'LOUD', 'LOUD', '/images/shanghai-2026/teams/loud.png'),
  ('100t', '100 Thieves', '100T', '/images/shanghai-2026/teams/100t.png'),
  ('vit', 'Team Vitality', 'VIT', '/images/shanghai-2026/teams/vit.png'),
  ('fut', 'FUT Esports', 'FUT', '/images/shanghai-2026/teams/fut-2026.png'),
  ('tl', 'Team Liquid', 'TL', '/images/shanghai-2026/teams/tl.png'),
  ('kc', 'Karmine Corp', 'KC', '/images/shanghai-2026/teams/kc-2026.png'),
  ('prx', 'Paper Rex', 'PRX', '/images/shanghai-2026/teams/prx-2026.png'),
  ('ns', 'Nongshim RedForce', 'NS', '/images/shanghai-2026/teams/ns.png'),
  ('ge', 'Global Esports', 'GE', '/images/shanghai-2026/teams/ge.png'),
  ('t1', 'T1', 'T1', '/images/shanghai-2026/teams/t1.png'),
  ('jdg', 'JD Gaming', 'JDG', '/images/shanghai-2026/teams/jdg.png'),
  ('xlg', 'Xi Lai Gaming', 'XLG', '/images/shanghai-2026/teams/xlg.png'),
  ('tyl', 'TYLOO', 'TYL', '/images/shanghai-2026/teams/tyl.png'),
  ('edg', 'EDward Gaming', 'EDG', '/images/shanghai-2026/teams/edg.png')
ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, short_name=EXCLUDED.short_name, logo_path=EXCLUDED.logo_path, updated_at=NOW();

INSERT INTO tournament_groups (id, tournament_id, name, display_order) VALUES
  ('champions-shanghai-2026-a', 'champions-shanghai-2026', 'A', 1),
  ('champions-shanghai-2026-b', 'champions-shanghai-2026', 'B', 2),
  ('champions-shanghai-2026-c', 'champions-shanghai-2026', 'C', 3),
  ('champions-shanghai-2026-d', 'champions-shanghai-2026', 'D', 4)
ON CONFLICT (id) DO NOTHING;
