CREATE TABLE IF NOT EXISTS playoff_bracket_seeds (
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  slot_key TEXT NOT NULL,
  team_id TEXT NOT NULL REFERENCES teams(id),
  updated_by TEXT NOT NULL REFERENCES auth_users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tournament_id, slot_key),
  UNIQUE (tournament_id, team_id),
  CHECK (slot_key IN ('T1','T2','T3','T4','T5','T6','T7','T8'))
);

CREATE TABLE IF NOT EXISTS playoff_match_predictions (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  match_key TEXT NOT NULL,
  winner_team_id TEXT NOT NULL REFERENCES teams(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, tournament_id, match_key),
  CHECK (match_key IN (
    'WB1','WB2','WB3','WB4','WB5','WB6','WB7',
    'LB1','LB2','LB3','LB4','LB5','LB6','GF'
  ))
);

CREATE INDEX IF NOT EXISTS playoff_match_predictions_tournament_user_idx
  ON playoff_match_predictions (tournament_id, user_id);

CREATE TABLE IF NOT EXISTS playoff_match_results (
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  match_key TEXT NOT NULL,
  winner_team_id TEXT NOT NULL REFERENCES teams(id),
  updated_by TEXT NOT NULL REFERENCES auth_users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tournament_id, match_key),
  CHECK (match_key IN (
    'WB1','WB2','WB3','WB4','WB5','WB6','WB7',
    'LB1','LB2','LB3','LB4','LB5','LB6','GF'
  ))
);
