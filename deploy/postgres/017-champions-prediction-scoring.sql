CREATE TABLE IF NOT EXISTS prediction_stages (
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK (stage IN ('group', 'quarterfinal', 'semifinal', 'final')),
  name TEXT NOT NULL,
  prediction_open_at TIMESTAMPTZ,
  prediction_lock_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'open', 'locked', 'scored')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tournament_id, stage),
  CHECK (prediction_open_at IS NULL OR prediction_lock_at IS NULL OR prediction_lock_at > prediction_open_at)
);

CREATE TABLE IF NOT EXISTS knockout_predictions (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK (stage IN ('quarterfinal', 'semifinal', 'final')),
  slot SMALLINT NOT NULL,
  team_id TEXT NOT NULL REFERENCES teams(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, tournament_id, stage, slot),
  UNIQUE (user_id, tournament_id, stage, team_id),
  CHECK ((stage = 'quarterfinal' AND slot BETWEEN 1 AND 4)
    OR (stage = 'semifinal' AND slot BETWEEN 1 AND 2)
    OR (stage = 'final' AND slot = 1))
);
CREATE INDEX IF NOT EXISTS knockout_predictions_tournament_user_idx
  ON knockout_predictions (tournament_id, user_id, stage);

CREATE TABLE IF NOT EXISTS knockout_results (
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK (stage IN ('quarterfinal', 'semifinal', 'final')),
  team_id TEXT NOT NULL REFERENCES teams(id),
  qualified BOOLEAN NOT NULL DEFAULT TRUE CHECK (qualified),
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tournament_id, stage, team_id)
);

CREATE TABLE IF NOT EXISTS user_event_scores (
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  group_score SMALLINT NOT NULL DEFAULT 0 CHECK (group_score BETWEEN 0 AND 12),
  quarterfinal_score SMALLINT NOT NULL DEFAULT 0 CHECK (quarterfinal_score BETWEEN 0 AND 8),
  semifinal_score SMALLINT NOT NULL DEFAULT 0 CHECK (semifinal_score BETWEEN 0 AND 6),
  final_score SMALLINT NOT NULL DEFAULT 0 CHECK (final_score BETWEEN 0 AND 4),
  total_score SMALLINT NOT NULL DEFAULT 0 CHECK (total_score BETWEEN 0 AND 30),
  coin_tier TEXT NOT NULL CHECK (coin_tier IN ('none', 'bronze', 'silver', 'gold', 'diamond')),
  last_calculated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tournament_id, user_id),
  CHECK (total_score = group_score + quarterfinal_score + semifinal_score + final_score)
);

CREATE TABLE IF NOT EXISTS score_breakdowns (
  id BIGSERIAL PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK (stage IN ('group', 'quarterfinal', 'semifinal', 'final')),
  source_id TEXT NOT NULL,
  team_id TEXT NOT NULL REFERENCES teams(id),
  score SMALLINT NOT NULL CHECK (score BETWEEN 0 AND 4),
  reason TEXT NOT NULL,
  calculated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tournament_id, user_id, stage, source_id)
);
CREATE INDEX IF NOT EXISTS score_breakdowns_tournament_user_idx
  ON score_breakdowns (tournament_id, user_id, stage);

INSERT INTO prediction_stages (tournament_id, stage, name, prediction_open_at, prediction_lock_at, status)
SELECT id, 'group', '小组赛', created_at, prediction_lock_at,
  CASE WHEN status = 'published' THEN 'open' ELSE 'upcoming' END
FROM tournaments WHERE id = 'champions-shanghai-2026'
ON CONFLICT (tournament_id, stage) DO UPDATE SET
  prediction_lock_at = COALESCE(prediction_stages.prediction_lock_at, EXCLUDED.prediction_lock_at);

INSERT INTO prediction_stages (tournament_id, stage, name) VALUES
  ('champions-shanghai-2026', 'quarterfinal', '八强'),
  ('champions-shanghai-2026', 'semifinal', '四强'),
  ('champions-shanghai-2026', 'final', '冠军')
ON CONFLICT (tournament_id, stage) DO NOTHING;
